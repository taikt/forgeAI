import * as crypto from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import * as https from 'https';

/**
 * Image Analysis Tool using Gemini Flash 1.5
 * 
 * This tool analyzes images by sending them to Gemini Flash API
 * and returns text descriptions for FreeModel Picker.
 */

const SUPPORTED_IMAGE_FORMATS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];

interface ImageAnalysisInput {
  filePath: string;
  prompt?: string;
}

interface ImageAnalysisBase64Input {
  base64Data: string;
  mimeType: string;
  prompt?: string;
  sourceLabel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  log?: Logger;
}

interface ImageAnalysisResult {
  content: string;
  metadata: {
    imageUrl: string;
    mimeType: string;
    analysisModel: string;
  };
}

function normalizeMimeType(ext: string): string {
  if (ext === 'jpg') return 'image/jpeg';
  return `image/${ext}`;
}

function getGeminiApiKey(override?: string): string {
  const geminiApiKey = override || process.env.GOOGLE_API_KEY || '';
  if (!geminiApiKey) {
    throw new Error('Gemini API Key not configured. Run "FreeModel Picker: Set Gemini API Key (Image Analysis)" command.');
  }
  return geminiApiKey;
}

type Logger = { info: (s: string) => void; warn: (s: string) => void };

const GEMINI_MODEL = 'gemini-2.5-flash';

async function callGeminiImageAnalysis(
  base64Data: string,
  mimeType: string,
  prompt: string,
  apiKeyOverride?: string,
  log?: Logger,
  modelOverride?: string,
): Promise<string> {
  const geminiApiKey = getGeminiApiKey(apiKeyOverride);
  const model = modelOverride || GEMINI_MODEL;
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`;

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
  };

  const bodyStr = JSON.stringify(payload);
  const url = new URL(apiUrl);
  const base64Bytes = Math.ceil(base64Data.length * 3 / 4);

  log?.info(`[Gemini] → POST https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent  mime=${mimeType}  imageBytes≈${base64Bytes}  promptLen=${prompt.length}`);
  const t0 = Date.now();

  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
        },
        timeout: 60000,
      },
      (res) => {
        log?.info(`[Gemini] ← HTTP ${res.statusCode}  elapsed=${Date.now() - t0}ms`);
        let data = '';
        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data) as Record<string, unknown>);
          } catch {
            reject(new Error(`Gemini API invalid JSON response: ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on('error', (err) => {
      log?.warn(`[Gemini] ✗ request error after ${Date.now() - t0}ms: ${err.message}`);
      reject(err);
    });
    req.on('timeout', () => {
      log?.warn(`[Gemini] ✗ request timed out after ${Date.now() - t0}ms`);
      req.destroy();
      reject(new Error('Gemini API request timed out'));
    });
    req.write(bodyStr);
    req.end();
  });

  const candidates = result.candidates as Array<{ content: { parts: Array<{ text?: string }> } }> | undefined;
  const text = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    const errObj = result.error as Record<string, unknown> | undefined;
    const errDetail = errObj
      ? `API error ${errObj.code}: ${errObj.message}`
      : `response: ${JSON.stringify(result).slice(0, 300)}`;
    log?.warn(`[Gemini] ✗ no text in response after ${Date.now() - t0}ms — ${errDetail}`);
    throw new Error(`Failed to get analysis result from Gemini API. ${errDetail}`);
  }
  log?.info(`[Gemini] ✓ analysis done  elapsed=${Date.now() - t0}ms  textLen=${text.length}`);
  return text;
}

/**
 * Analyze image using Gemini Flash 1.5 API
 */
export async function analyzeImage(input: ImageAnalysisInput): Promise<ImageAnalysisResult> {
  const { filePath, prompt = 'Describe this image in detail.' } = input;

  // Validate file extension
  const ext = path.extname(filePath).toLowerCase().slice(1);
  if (!SUPPORTED_IMAGE_FORMATS.includes(ext)) {
    throw new Error(`Unsupported image format: .${ext}. Supported: ${SUPPORTED_IMAGE_FORMATS.join(', ')}`);
  }

  // Check file exists
  if (!fs.existsSync(filePath)) {
    throw new Error(`Image file not found: ${filePath}`);
  }

  // Read and encode image
  const imageBuffer = fs.readFileSync(filePath);
  const base64Image = imageBuffer.toString('base64');
  const mimeType = normalizeMimeType(ext);

  try {
    const text = await callGeminiImageAnalysis(base64Image, mimeType, prompt);

    return {
      content: text,
      metadata: {
        imageUrl: filePath,
        mimeType: mimeType,
        analysisModel: GEMINI_MODEL,
      },
    };
  } catch (error: any) {
    throw new Error(`Gemini API request failed: ${error.message}`);
  }
}

export async function analyzeImageFromBase64(input: ImageAnalysisBase64Input): Promise<ImageAnalysisResult> {
  const {
    base64Data,
    mimeType,
    prompt = 'Describe this image in detail.',
    sourceLabel = 'inline-image',
    geminiApiKey,
    geminiModel,
    log,
  } = input;

  if (!base64Data) {
    throw new Error('Empty image data');
  }

  if (!mimeType.startsWith('image/')) {
    throw new Error(`Unsupported mime type: ${mimeType}`);
  }

  try {
    const usedModel = geminiModel || GEMINI_MODEL;
    const text = await callGeminiImageAnalysis(base64Data, mimeType, prompt, geminiApiKey, log, geminiModel);
    return {
      content: text,
      metadata: {
        imageUrl: sourceLabel,
        mimeType,
        analysisModel: usedModel,
      },
    };
  } catch (error: any) {
    throw new Error(`Gemini API request failed: ${error.message}`);
  }
}
