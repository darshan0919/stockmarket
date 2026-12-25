'use strict';

const fs = require('fs');
const { loadEnv } = require('../lib/env');

loadEnv();
const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('No GEMINI_API_KEY found.');
  process.exit(1);
}

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-helium';
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
const MODEL_CHAIN = [...new Set([PRIMARY_MODEL, FALLBACK_MODEL].filter(Boolean))];
let activeModelIdx = 0;

/**
 * Return the currently active Gemini model name in the fallback chain.
 *
 * @returns {string} Active model identifier (e.g. 'gemini-helium').
 */
function getActiveModel() {
  return MODEL_CHAIN[activeModelIdx] || PRIMARY_MODEL;
}

class QuotaExhaustedError extends Error {
  constructor(message, { retryAfterSec = null, exhaustedModels = [] } = {}) {
    super(message);
    this.name = 'QuotaExhaustedError';
    this.retryAfterSec = retryAfterSec;
    this.exhaustedModels = exhaustedModels;
  }
}

async function uploadFileToGemini(filePath, mimeType, displayName) {
  const stat = fs.statSync(filePath);
  console.log(`Starting upload for ${displayName} (${(stat.size / 1024 / 1024).toFixed(1)} MB)...`);

  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${API_KEY}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(stat.size),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file: { display_name: displayName } }),
    }
  );

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(`Upload start failed (HTTP ${startRes.status}): ${errText}`);
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) throw new Error('No upload URL returned from Gemini');

  const stream = fs.createReadStream(filePath);
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(stat.size),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: stream,
    duplex: 'half',
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Upload bytes failed (HTTP ${uploadRes.status}): ${errText}`);
  }

  const fileData = await uploadRes.json();
  const fileObj = fileData.file;
  console.log(`Uploaded: ${fileObj.name} (${fileObj.uri})`);

  let state = fileObj.state;
  while (state === 'PROCESSING') {
    console.log(`Waiting for ${fileObj.name} to finish processing...`);
    await new Promise((r) => setTimeout(r, 5000));
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${fileObj.name}?key=${API_KEY}`
    );
    const checkJson = await checkRes.json();
    state = checkJson.state;
  }

  if (state === 'FAILED') {
    throw new Error(`Gemini file processing failed for ${fileObj.name}`);
  }

  console.log(`File ${fileObj.name} is ready (state: ${state})`);
  return fileObj;
}

/**
 * Build domain-tailored prompt based on channel or source.
 *
 * @param {string} title
 * @param {string} [channel]
 * @returns {string}
 */
function buildTranscriptionPrompt(title, channel = '') {
  const ch = (channel || '').toLowerCase();

  if (ch.includes('chartitude') || ch.includes('chartist') || ch.includes('saraogi')) {
    return `You are transcribing a technical analysis, market strategy, and trading masterclass lecture from Chartitude (The Chartist / Kunal Saraogi) titled "${title}".
Please produce a comprehensive, structured output in Markdown with:
1. # ${title}
2. ## Executive Summary & Core Frameworks
3. ## Key Trading Principles, Setups & Chart Case Studies
4. ## Comprehensive Transcript & Structured Lecture Notes
Include all specific stock setups, chart patterns, support/resistance levels, indicators (RSI, moving averages, breakouts, volumes), risk management rules, and market psychology lessons taught in the session.`;
  }

  if (ch.includes('lamba')) {
    return `You are transcribing a corporate finance, accounting, and business management lecture from Dr. Anil Lamba (Romancing the Balance Sheet) titled "${title}".
Please produce a comprehensive, structured output in Markdown with:
1. # ${title}
2. ## Executive Summary & Core Frameworks
3. ## Key Financial Principles & Balance Sheet Rules
4. ## Comprehensive Transcript & Structured Lecture Notes
Include all financial rules (Rule of Two, Good/Bad borrowing, cost of capital, working capital cycle, inventory turns, cash flow vs profit, debtor management, leverage, solvency) and real business case studies explained in the session.`;
  }

  if (ch.includes('kushal') || ch.includes('lodha')) {
    return `You are transcribing an investing, fund-management podcast, or personal finance session from Kushal Lodha (@KushalLodha548 / Konversation with Kushal) titled "${title}".
Please produce a comprehensive, structured output in Markdown with:
1. # ${title}
2. ## Executive Summary & Core Frameworks
3. ## Key Investing Principles, Guest Insights & Case Studies
4. ## Comprehensive Transcript & Structured Discussion Notes
Include all stock-picking frameworks, sector insights (banking, NBFCs, special situations, cyclicals), valuation metrics, asset allocation rules, risk management lessons, and specific company/fund-manager examples discussed in the session.`;
  }

  // Default: SOIC or general equity research
  return `You are transcribing an equity research and investing masterclass lecture from SOIC (School of Intrinsic Compounding) titled "${title}".
Please produce a comprehensive, structured output in Markdown with:
1. # ${title}
2. ## Executive Summary & Core Frameworks
3. ## Key Investment Principles & Case Studies
4. ## Comprehensive Transcript & Structured Lecture Notes
Include all specific company examples, financial metrics (ROCE, ROE, margins, multiples, growth rates), business models, moat definitions, and mental models taught in the session.`;
}

async function callGeminiWithFallback(buildBody, title, emptyErrLabel) {
  const maxAttemptsPerModel = 5;
  const retryDelaysSec = [];
  let idx = activeModelIdx;

  while (idx < MODEL_CHAIN.length) {
    if (idx < activeModelIdx) {
      idx = activeModelIdx;
      continue;
    }
    const model = MODEL_CHAIN[idx];
    let attempts = 0;
    let modelExhausted = false;

    while (attempts < maxAttemptsPerModel) {
      attempts++;
      const genRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildBody()),
        }
      );

      if (genRes.status === 429) {
        const errJson = await genRes.json().catch(() => ({}));
        const retryDetails = errJson.error?.details?.find((d) => d.retryDelay);
        let waitSec = 25;
        if (retryDetails && retryDetails.retryDelay) {
          const parsedSec = parseInt(retryDetails.retryDelay, 10);
          if (!isNaN(parsedSec)) {
            if (parsedSec > 120) {
              retryDelaysSec.push(parsedSec);
              console.warn(
                `[${model}] Quota exhausted (requested retry delay ${parsedSec}s > 120s).`
              );
              modelExhausted = true;
              break;
            }
            waitSec = parsedSec + 5;
          }
        }
        console.log(
          `[${model}] Rate limit (429) hit, waiting ${waitSec}s before retry ${attempts}/${maxAttemptsPerModel}...`
        );
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }

      if (!genRes.ok) {
        const errText = await genRes.text();
        throw new Error(`Generation failed (${model}, HTTP ${genRes.status}): ${errText}`);
      }

      const genJson = await genRes.json();
      const text = genJson.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error(`No text returned in ${emptyErrLabel}: ${JSON.stringify(genJson)}`);
      }
      return text.trim();
    }

    if (modelExhausted || attempts >= maxAttemptsPerModel) {
      if (idx + 1 < MODEL_CHAIN.length) {
        if (activeModelIdx === idx) {
          activeModelIdx = idx + 1;
          console.warn(`Switching Gemini model from ${model} -> ${MODEL_CHAIN[activeModelIdx]}...`);
        }
        idx = Math.max(idx + 1, activeModelIdx);
        continue;
      }
      const minRetrySec = retryDelaysSec.length ? Math.min(...retryDelaysSec) : null;
      const retryNote = minRetrySec
        ? ` Next quota available in ~${Math.ceil(minRetrySec / 60)}m (${minRetrySec}s).`
        : '';
      throw new QuotaExhaustedError(
        `All Gemini models exhausted (${MODEL_CHAIN.join(', ')}).${retryNote}`,
        { retryAfterSec: minRetrySec, exhaustedModels: [...MODEL_CHAIN] }
      );
    }
  }
}

async function transcribeAudio(fileObj, title, channel = '') {
  const model = MODEL_CHAIN[activeModelIdx] || PRIMARY_MODEL;
  console.log(`Generating transcript for ${title} using ${model}...`);
  const prompt = buildTranscriptionPrompt(title, channel);
  return callGeminiWithFallback(
    () => ({
      contents: [
        {
          parts: [
            { file_data: { file_uri: fileObj.uri, mime_type: fileObj.mimeType } },
            { text: prompt },
          ],
        },
      ],
    }),
    title,
    'generation'
  );
}

async function describeImage(filePath, mimeType = 'image/jpeg', context = {}) {
  const stat = fs.statSync(filePath);
  const sizeMb = (stat.size / 1024 / 1024).toFixed(2);
  const title = context.title || context.handle || 'image';
  const model = MODEL_CHAIN[activeModelIdx] || PRIMARY_MODEL;
  console.log(`Analyzing image ${title} (${sizeMb} MB) with ${model}...`);

  let prompt = `Analyze this image extracted from an Indian financial/stock market research post.
- If it is a stock price chart or technical chart: identify the stock symbol/ticker, exchange (NSE/BSE), timeframe, chart pattern, support/resistance levels, indicators, moving averages, and actionable observations.
- If it is a financial table, quarterly result, balance sheet, or filing extract: transcribe and extract the key financial metrics (revenue, margins, EBITDA, PAT, debt, guidance, order wins).
- If it is an educational framework, slide, infographic, or text screenshot: transcribe and structure the core principles and rules taught.
- If it is a casual meme or non-financial photo: provide a concise 1-sentence description.
Output a structured, clear markdown summary.`;

  if (context.handle) {
    prompt += `\nAuthor context: @${context.handle}. Tweet text context: "${context.tweet || ''}".`;
  }

  const imageBuffer = fs.readFileSync(filePath);
  const b64Data = imageBuffer.toString('base64');

  return callGeminiWithFallback(
    () => ({
      contents: [
        {
          parts: [
            {
              inline_data: {
                mime_type: mimeType,
                data: b64Data,
              },
            },
            { text: prompt },
          ],
        },
      ],
    }),
    title,
    'image generation'
  );
}

module.exports = {
  uploadFileToGemini,
  transcribeAudio,
  describeImage,
  buildTranscriptionPrompt,
  QuotaExhaustedError,
  MODEL_CHAIN,
  getActiveModel,
};
