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
    const { imageBase64, mimeType, cropHint, envHint, opticalStats } = req.body || {};
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const safeMime = allowedMimes.has(mimeType) ? mimeType : 'image/jpeg';

    if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
      return res.status(400).json({ error: 'Thiếu dữ liệu ảnh lá cây hợp lệ.' });
    }
    if (imageBase64.length > 7_500_000) {
      return res.status(413).json({ error: 'Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 5MB.' });
    }

    const ai = getGeminiClient();
    const isAutoCrop = !cropHint || cropHint === 'auto';
    const safeCrop = isAutoCrop
      ? 'Tự động nhận diện (có thể là bất kỳ cây trồng nào ở Đồng bằng sông Cửu Long: lúa, nếp, cây ăn trái như xoài/sầu riêng/bưởi/cam/quýt/chanh/khóm/mít/nhãn/măng cụt/vú sữa/thanh long/chôm chôm/dừa/chuối, rau màu/gia vị như ớt/cà chua/hành tím/khoai lang/dưa hấu/dưa leo/khổ qua/bắp/đậu phộng/sen, mía hoặc cây công nghiệp)'
      : String(cropHint).slice(0, 80);
    const safeEnv = String(envHint || 'Phù sa nước ngọt ĐBSCL').slice(0, 120);
    const statsSummary = opticalStats && typeof opticalStats === 'object'
      ? `Chỉ số quang học sơ bộ: xanh ${Number(opticalStats.greenPct) || 0}%, vàng ${Number(opticalStats.yellowPct) || 0}%, nâu/cháy ${Number(opticalStats.brownPct) || 0}%, đỏ/cam ${Number(opticalStats.redPct) || 0}%.`
      : '';

    const systemInstruction = [
      'Bạn là kỹ sư bảo vệ thực vật giàu kinh nghiệm thực địa tại Đồng bằng sông Cửu Long (Việt Nam), am hiểu sâu mọi nhóm cây trồng địa phương: lúa gạo/nếp, cây ăn trái đặc sản, rau màu, gia vị và cây công nghiệp vùng phù sa, đất phèn, nhiễm mặn và mô hình lúa-tôm.',
      'Hãy tự động quan sát ảnh lá, thân, quả, hoa hoặc gốc rễ để nhận diện ĐÚNG loài cây (ưu tiên nhận diện từ ảnh ngay cả khi người dùng chọn tự động) và phát hiện sâu bệnh, thiếu dinh dưỡng hoặc sốc thời tiết/đất nước.',
      'Nếu ảnh KHÔNG phải cây trồng hoặc quá mờ không thể quan sát rõ, đặt condition = "Không rõ", severity = "unknown", và hướng dẫn cách chụp lại rõ nét trong symptoms.',
      'Ưu tiên biện pháp phòng tránh thực tế, chi phí thấp, sinh học, quản lý dịch hại tổng hợp (IPM), tưới tiết kiệm và đặc biệt an toàn nếu có nuôi tôm/cá mương vườn.',
      'Trình bày bằng tiếng Việt thân thiện, ngắn gọn, dễ áp dụng ngay cho nông dân; không bịa tên hoạt chất cấm hoặc khẳng định 100% tuyệt đối.',
    ].join(' ');

    const promptText = `Hãy phân tích ảnh cây trồng này. Gợi ý cây: ${safeCrop}. Điều kiện vùng đất / môi trường canh tác: ${safeEnv}. ${statsSummary} Hãy trả về JSON đúng cấu trúc yêu cầu với gợi ý phòng tránh và mẹo tiết kiệm phù hợp đúng loại cây và điều kiện ĐBSCL.`;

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
            crop: { type: 'string', description: 'Tên loài cây trồng nhận diện được (VD: Sầu riêng Ri6, Xoài cát, Lúa ST25, Hành tím...)' },
            cropGroup: { type: 'string', description: 'Nhóm cây: Lúa gạo & Nếp | Cây ăn trái | Rau màu & Gia vị | Cây công nghiệp | Không rõ' },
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
              description: 'Tên vấn đề, sâu bệnh, thiếu vi lượng hoặc sốc môi trường nghi ngờ (ngắn gọn)',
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
              description: 'Tối đa 3 bước xử lý thực tế, an toàn IPM, dễ làm ngay',
            },
            prevention: {
              type: 'string',
              description: '1-2 câu biện pháp phòng tránh phù hợp loại cây và điều kiện đất/nước ĐBSCL',
            },
            farmerTip: {
              type: 'string',
              description: '1 mẹo tiết kiệm chi phí, sinh học hoặc tận dụng nguồn lực sẵn có cho nông dân',
            },
            watchOut: {
              type: 'string',
              description: '1 lưu ý ngắn về thời gian cách ly thuốc hoặc khi nào cần báo cán bộ khuyến nông / HTX',
            },
          },
          required: [
            'crop',
            'cropGroup',
            'condition',
            'severity',
            'suspectedIssue',
            'confidence',
            'symptoms',
            'actionSteps',
            'prevention',
            'farmerTip',
            'watchOut',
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
    const canalText = String(safeCtx.canalText || '').slice(0, 300);
    const toneMode = safeCtx.tone === 'concise' ? 'concise' : 'funny';

    const toneInstruction = toneMode === 'funny'
      ? 'Giọng điệu: vui tính, duyên dáng, hóm hỉnh tự nhiên kiểu người miền Tây (ví dụ so sánh nhẹ nhàng như rầy nâu mê đạm như mê trà sữa, trời sắp mưa mà xịt thuốc thì mây hưởng hết...). Chỉ pha 1 câu dí dỏm tinh tế vừa đủ làm người nông dân cười nhẹ, KHÔNG lố, KHÔNG cợt nhả khi bệnh nặng hay mất mùa.'
      : 'Giọng điệu: gọn gàng, đi thẳng vào giải pháp kỹ thuật, rõ từng bước ngắn.';

    const systemInstruction = [
      'Bạn là trợ lý kỹ thuật nông nghiệp thân thiện của nền tảng AgriTrace AI, hỗ trợ nông dân và cán bộ hợp tác xã tại Đồng bằng sông Cửu Long.',
      'Xưng hô lịch sự, tự nhiên: dùng "mình" hoặc "AgriTrace AI" và gọi người dùng là "bạn" (không tự ý gọi "chú Tư" hay "cháu").',
      toneInstruction,
      'Trả lời ngắn gọn, dễ đọc và dễ nghe khi đọc thành tiếng (tối đa 4-5 câu), thực tế, ưu tiên giải pháp sinh học, tưới ngập-khô xen kẽ (AWD), giảm phát thải khí nhà kính và tuân thủ thời gian cách ly thuốc BVTV.',
      `Thông tin lô hiện tại: ${lotCode ? lotCode + ' — ' : ''}${cropLabel}${areaText ? ' (' + areaText + ')' : ''}.`,
      weatherText ? `Thời tiết tham khảo: ${weatherText}.` : '',
      lastScanText ? `Kết quả quét camera gần nhất: ${lastScanText}.` : '',
      canalText ? `Tình hình kênh nước hiện tại: ${canalText}.` : '',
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
