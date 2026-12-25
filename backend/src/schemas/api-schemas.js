/**
 * Dependency-free request & entity schema validators across all backend modules.
 */

const { ValidationError } = require('../errors/app-errors');
const { MANAGED_PROVIDER_KEY_MAP, sanitizeEnvValue } = require('../config/env');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUPPORTED_PROVIDERS = new Set(['auto', 'gemini', 'gemini35', 'sarvam', 'groq', 'cartesia', 'chariot', 'gnani', 'indic_whisperx', 'elevenlabs', 'deepgram']);
const SUPPORTED_LANGUAGES = new Set(['auto', 'te', 'hi', 'ta', 'ml', 'kn', 'en']);

function assertPlainObject(value, label = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${label} must be a JSON object.`);
  }
  return value;
}

function assertNonEmptyString(value, field, maxLen = 200) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`${field} must be a non-empty string.`);
  }
  if (value.trim().length > maxLen) {
    throw new ValidationError(`${field} exceeds ${maxLen} characters.`);
  }
  return value.trim();
}

function assertUuid(value, field = 'id') {
  if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
    throw new ValidationError(`${field} must be a valid UUID.`);
  }
  return value.toLowerCase();
}

function validateSaveConfigPayload(payload) {
  const obj = assertPlainObject(payload, 'config payload');
  const allowedKeys = Object.keys(MANAGED_PROVIDER_KEY_MAP);
  const envUpdates = {};

  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key)) {
      throw new ValidationError(`Unsupported configuration key "${key}".`);
    }
    if (obj[key] !== undefined) {
      envUpdates[MANAGED_PROVIDER_KEY_MAP[key]] = sanitizeEnvValue(obj[key], key);
    }
  }

  return envUpdates;
}

function validateProjectCreate(payload) {
  const obj = assertPlainObject(payload, 'project');
  const title = assertNonEmptyString(obj.title, 'title', 160);
  const language = obj.language ? String(obj.language).toLowerCase() : 'auto';
  if (!SUPPORTED_LANGUAGES.has(language)) {
    throw new ValidationError(`Unsupported language "${language}".`);
  }
  return {
    title,
    language,
    templateId: obj.templateId ? assertNonEmptyString(obj.templateId, 'templateId', 80) : null,
    brandKitId: obj.brandKitId ? assertUuid(obj.brandKitId, 'brandKitId') : null
  };
}

function validateUploadUrlRequest(payload) {
  const obj = assertPlainObject(payload, 'upload request');
  const projectId = assertUuid(obj.projectId, 'projectId');
  const fileName = assertNonEmptyString(obj.fileName, 'fileName', 255);
  const mimeType = assertNonEmptyString(obj.mimeType, 'mimeType', 120).toLowerCase();
  const sizeBytes = Number(obj.sizeBytes);
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
    throw new ValidationError('sizeBytes must be a positive integer.');
  }
  const assetRole = obj.assetRole || 'source_video';
  if (!['source_video', 'extracted_audio', 'logo'].includes(assetRole)) {
    throw new ValidationError(`Unsupported assetRole "${assetRole}".`);
  }
  return { projectId, fileName, mimeType, sizeBytes, assetRole };
}

function validateTranscriptionRequest(payload) {
  const obj = assertPlainObject(payload, 'transcription request');
  const provider = String(obj.provider || 'gemini').toLowerCase();
  const language = String(obj.language || 'auto').toLowerCase();
  if (!SUPPORTED_PROVIDERS.has(provider)) {
    throw new ValidationError(`Unsupported provider "${provider}".`);
  }
  if (!SUPPORTED_LANGUAGES.has(language)) {
    throw new ValidationError(`Unsupported language "${language}".`);
  }
  return {
    provider,
    language,
    projectId: obj.projectId ? assertUuid(obj.projectId, 'projectId') : null,
    mediaAssetId: obj.mediaAssetId ? assertUuid(obj.mediaAssetId, 'mediaAssetId') : null
  };
}

function validateTranslationRequest(payload) {
  const obj = assertPlainObject(payload, 'translation request');
  const targetLang = assertNonEmptyString(obj.targetLang, 'targetLang', 32).toLowerCase();
  if (!SUPPORTED_LANGUAGES.has(targetLang) || targetLang === 'auto') {
    throw new ValidationError(`Unsupported targetLang "${targetLang}".`);
  }
  if (!Array.isArray(obj.texts) || obj.texts.length === 0 || obj.texts.length > 500) {
    throw new ValidationError('texts must be a non-empty array of at most 500 caption strings.');
  }
  const texts = obj.texts.map((t, i) => {
    if (typeof t !== 'string') {
      throw new ValidationError(`texts[${i}] must be a string.`);
    }
    if (t.length > 1000) {
      throw new ValidationError(`texts[${i}] exceeds 1000 characters.`);
    }
    return t;
  });
  return { targetLang, texts };
}

function validateCheckoutRequest(payload) {
  const obj = assertPlainObject(payload, 'checkout request');
  const planCode = assertNonEmptyString(obj.planCode, 'planCode', 32).toLowerCase();
  const mode = (obj.mode || 'subscription').toLowerCase();
  if (!['subscription', 'order'].includes(mode)) {
    throw new ValidationError(`Unsupported billing checkout mode "${mode}".`);
  }
  return { planCode, mode };
}

function validateVerifyPaymentPayload(payload) {
  const obj = assertPlainObject(payload, 'payment verification');
  const razorpayPaymentId = assertNonEmptyString(obj.razorpay_payment_id, 'razorpay_payment_id', 120);
  const razorpaySignature = assertNonEmptyString(obj.razorpay_signature, 'razorpay_signature', 256);
  const razorpaySubscriptionId = obj.razorpay_subscription_id
    ? assertNonEmptyString(obj.razorpay_subscription_id, 'razorpay_subscription_id', 120)
    : null;
  const razorpayOrderId = obj.razorpay_order_id
    ? assertNonEmptyString(obj.razorpay_order_id, 'razorpay_order_id', 120)
    : null;
  if (!razorpaySubscriptionId && !razorpayOrderId) {
    throw new ValidationError('Either razorpay_subscription_id or razorpay_order_id is required.');
  }
  return { razorpayPaymentId, razorpaySignature, razorpaySubscriptionId, razorpayOrderId };
}

function validatePagination(searchParams) {
  const rawLimit = searchParams?.get ? searchParams.get('limit') : searchParams?.limit;
  const rawOffset = searchParams?.get ? searchParams.get('offset') : searchParams?.offset;
  const limit = rawLimit !== undefined && rawLimit !== null ? Number(rawLimit) : 20;
  const offset = rawOffset !== undefined && rawOffset !== null ? Number(rawOffset) : 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError('limit must be an integer between 1 and 100.');
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new ValidationError('offset must be a non-negative integer.');
  }
  return { limit, offset };
}

module.exports = {
  SUPPORTED_PROVIDERS,
  SUPPORTED_LANGUAGES,
  assertPlainObject,
  assertNonEmptyString,
  assertUuid,
  validateSaveConfigPayload,
  validateProjectCreate,
  validateUploadUrlRequest,
  validateTranscriptionRequest,
  validateTranslationRequest,
  validateCheckoutRequest,
  validateVerifyPaymentPayload,
  validatePagination
};
