import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const AI_MODEL = 'gemini-helium';

app.use(express.json({ limit: '10mb' }));

const ALLOWED_STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
  ['/script.js', 'script.js'],
  ['/firebase-auth.js', 'firebase-auth.js'],
  ['/firebase-applet-config.json', 'firebase-applet-config.json'],
  ['/manifest.json', 'manifest.json'],
  ['/sw.js', 'sw.js'],
  ['/src/assets/images/login_mekong_rice_1798680916755.jpg', 'src/assets/images/login_mekong_rice_1798680916755.jpg'],
]);

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('Chưa cấu hình GEMINI_API_KEY trên máy chủ.');
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function handleAiError(res, err) {
  const status = err?.statusCode || err?.status || 500;
  const rawMsg = String(err?.message || 'Lỗi kết nối dịch vụ AI.');
  if (status === 503 || rawMsg.includes('GEMINI_API_KEY')) {
    return res.status(503).json({
      error: 'Máy chủ chưa có khóa Gemini API. Vui lòng kiểm tra trong mục Settings > Secrets.',
    });
  }
  if (status === 429) {
    return res.status(429).json({
      error: 'Đã chạm giới hạn lượt gọi AI lúc này. Vui lòng thử lại sau ít phút.',
    });
  }
  if (status === 400 || status === 403) {
    return res.status(status).json({
      error: 'Yêu cầu AI bị từ chối hoặc khóa API chưa hợp lệ. Vui lòng kiểm tra lại.',
    });
  }
  console.error('[AI endpoint error]', status, rawMsg);
  return res.status(status >= 400 && status < 600 ? status : 500).json({
    error: 'Không thể hoàn tất phân tích AI lúc này. Vui lòng thử lại.',
  });
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/ai/status', (_req, res) => {
  res.json({
    available: Boolean(process.env.GEMINI_API_KEY),
    model: AI_MODEL,
  });
});

app.post('/api/ai/diagnose', async (req, res) => {
  try {
    const { imageBase64, mimeType, cropHint, opticalStats } = req.body || {};
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const safeMime = allowedMimes.has(mimeType) ? mimeType : 'image/jpeg';

    if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
      return res.status(400).json({ error: 'Thiếu dữ liệu ảnh lá cây hợp lệ.' });
    }
    if (imageBase64.length > 7_500_000) {
      return res.status(413).json({ error: 'Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 5MB.' });
    }

    const ai = getGeminiClient();
    const safeCrop = String(cropHint || 'Cây trồng ĐBSCL').slice(0, 80);
    const statsSummary = opticalStats && typeof opticalStats === 'object'
      ? `Chỉ số quang học sơ bộ: xanh ${Number(opticalStats.greenPct) || 0}%, vàng ${Number(opticalStats.yellowPct) || 0}%, nâu/cháy ${Number(opticalStats.brownPct) || 0}%, đỏ/cam ${Number(opticalStats.redPct) || 0}%.`
      : '';

    const systemInstruction = [
      'Bạn là kỹ sư bảo vệ thực vật tại Đồng bằng sông Cửu Long (Việt Nam).',
      'Hãy quan sát kỹ ảnh lá/thân/quả cây trồng và trả về kết quả chẩn đoán chính xác, thực tế, dễ hiểu bằng tiếng Việt.',
      'Nếu ảnh KHÔNG phải cây trồng hoặc quá mờ không thể quan sát lá, đặt condition = "Không rõ" và nêu rõ lý do trong symptoms.',
      'Ưu tiên biện pháp canh tác an toàn, sinh học, quản lý dịch hại tổng hợp (IPM) và nhắc người dân tham khảo cán bộ khuyến nông khi bệnh lan rộng.',
      'Không bịa tên hoạt chất cấm hoặc khẳng định 100% tuyệt đối.',
    ].join(' ');

    const promptText = `Hãy phân tích ảnh cây trồng này. Lô cây người dùng đang chọn: ${safeCrop}. ${statsSummary} Trả về JSON đúng cấu trúc yêu cầu.`;

    const interaction = await ai.interactions.create({
      model: AI_MODEL,
      system_instruction: systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: safeMime,
          data: imageBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            crop: { type: 'string', description: 'Tên cây trồng hoặc bộ phận quan sát được' },
            condition: {
              type: 'string',
              description: 'Một trong: Khỏe mạnh | Cảnh báo nhẹ | Nghi bệnh | Không rõ',
            },
            severity: {
              type: 'string',
              description: 'Một trong: low | warn | high | unknown',
            },
            suspectedIssue: {
              type: 'string',
              description: 'Tên vấn đề hoặc sâu bệnh nghi ngờ (ngắn gọn)',
            },
            confidence: {
              type: 'integer',
              description: 'Độ tin cậy ước tính từ 0 đến 100',
            },
            symptoms: {
              type: 'string',
              description: 'Mô tả ngắn gọn dấu hiệu thấy trên ảnh (1-2 câu)',
            },
            actionSteps: {
              type: 'array',
              items: { type: 'string' },
              description: 'Tối đa 3 bước xử lý thực tế, ngắn gọn',
            },
            prevention: {
              type: 'string',
              description: '1 câu gợi ý phòng ngừa lâu dài',
            },
          },
          required: [
            'crop',
            'condition',
            'severity',
            'suspectedIssue',
            'confidence',
            'symptoms',
            'actionSteps',
            'prevention',
          ],
        },
      },
    });

    const rawJson = interaction.output_text?.trim() || '{}';
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return res.status(502).json({ error: 'Phản hồi phân tích ảnh chưa đúng định dạng. Vui lòng thử chụp lại.' });
    }

    return res.json({ diagnosis: parsed, model: AI_MODEL });
  } catch (err) {
    return handleAiError(res, err);
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { message, history, context } = req.body || {};
    const userMessage = String(message || '').trim().slice(0, 1200);
    if (!userMessage) {
      return res.status(400).json({ error: 'Vui lòng nhập nội dung câu hỏi.' });
    }

    const ai = getGeminiClient();
    const safeCtx = context && typeof context === 'object' ? context : {};
    const cropLabel = String(safeCtx.variety || 'Lúa ST25').slice(0, 80);
    const lotCode = String(safeCtx.lotCode || '').slice(0, 60);
    const areaText = String(safeCtx.areaText || '').slice(0, 80);
    const weatherText = String(safeCtx.weatherText || '').slice(0, 200);
    const lastScanText = String(safeCtx.lastScanText || '').slice(0, 400);

    const systemInstruction = [
      'Bạn là trợ lý kỹ thuật nông nghiệp thân thiện của nền tảng AgriTrace AI, hỗ trợ nông dân và cán bộ hợp tác xã tại Đồng bằng sông Cửu Long.',
      'Xưng hô lịch sự, tự nhiên: dùng "mình" hoặc "AgriTrace AI" và gọi người dùng là "bạn" (không tự ý gọi "chú Tư" hay "cháu").',
      'Trả lời ngắn gọn, dễ đọc (tối đa 4-6 câu hoặc gạch đầu dòng gọn), thực tế, ưu tiên giải pháp sinh học, tưới ngập-khô xen kẽ (AWD), giảm phát thải khí nhà kính và tuân thủ thời gian cách ly thuốc BVTV.',
      `Thông tin lô hiện tại: ${lotCode ? lotCode + ' — ' : ''}${cropLabel}${areaText ? ' (' + areaText + ')' : ''}.`,
      weatherText ? `Thời tiết tham khảo: ${weatherText}.` : '',
      lastScanText ? `Kết quả quét camera gần nhất: ${lastScanText}.` : '',
    ].filter(Boolean).join(' ');

    const turns = Array.isArray(history)
      ? history
          .slice(-8)
          .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string' && item.text.trim())
          .map((item) => ({
            type: item.role === 'user' ? 'user_input' : 'model_output',
            content: [{ type: 'text', text: item.text.trim().slice(0, 800) }],
          }))
      : [];

    const input = turns.length > 0
      ? [...turns, { type: 'user_input', content: [{ type: 'text', text: userMessage }] }]
      : userMessage;

    const interaction = await ai.interactions.create({
      model: AI_MODEL,
      system_instruction: systemInstruction,
      input,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      return res.status(502).json({ error: 'Trợ lý AI chưa tạo được câu trả lời. Vui lòng thử lại.' });
    }

    return res.json({ reply, model: AI_MODEL });
  } catch (err) {
    return handleAiError(res, err);
  }
});

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }
  const fileName = ALLOWED_STATIC_FILES.get(req.path);
  if (!fileName) {
    return next();
  }
  const filePath = path.join(__dirname, fileName);
  if (fileName === 'sw.js') {
    res.setHeader('Service-Worker-Allowed', '/');
  }
  res.sendFile(filePath);
});

app.get('*', (req, res) => {
  if (req.path.includes('.')) {
    return res.status(404).send('Not found');
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`AgriTrace AI server listening on http://${HOST}:${PORT}`);
});
