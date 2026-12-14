/* 根据服务商结构化响应判断调用结果。只认官方明确字段，不用正文关键词或速度快慢猜测审核。 */
'use strict';

const KIND = Object.freeze({
  ok: 'ok',
  length: 'length',
  moderation: 'moderation',
  auth: 'auth',
  forbidden: 'forbidden',
  billing: 'billing',
  rateLimit: 'rate_limit',
  notFound: 'not_found',
  unavailable: 'unavailable',
  badRequest: 'bad_request',
  empty: 'empty',
  invalidJson: 'invalid_json',
  timeout: 'timeout',
  network: 'network',
  program: 'program',
  cancelled: 'cancelled',
  server: 'server',
  unknown: 'unknown'
});

const LENGTH_NOTICE = '\n（程序提示：这条回复因模型输出长度上限被截断，后面没写完。）';

function errorCode(body) {
  if (!body || typeof body !== 'object') return '';
  const err = body.error && typeof body.error === 'object' ? body.error : body;
  const raw = err.code != null ? err.code : err.Code != null ? err.Code : body.code;
  return raw == null ? '' : String(raw).trim();
}

function finishReasonOf(choice, body) {
  const c = choice || (body && Array.isArray(body.choices) ? body.choices[0] : null) || {};
  return String(c.finish_reason || c.finishReason || (body && (body.finish_reason || body.finishReason)) || '');
}

function choiceContent(choice) {
  if (!choice || typeof choice !== 'object') return '';
  const raw = choice.message && choice.message.content;
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.map((x) => (x && x.text) || '').join('');
  return '';
}

/** 官方审核错误码（方舟错误码文档）。ContentSecurityDetectionError 是风控服务失败，不是命中。 */
function moderationFromCode(code) {
  const c = String(code || '');
  if (!c || /^ContentSecurityDetectionError$/i.test(c)) return null;
  const isSens = /SensitiveContentDetected/i.test(c);
  const isRisk = /RiskDetection/i.test(c);
  if (!isSens && !isRisk) return null;
  if (/^Output/i.test(c) || /(?:^|[.])Output/i.test(c)) return { side: 'output', code: c, signal: 'error.code' };
  if (/^Input/i.test(c) || /(?:^|[.])Input/i.test(c)) return { side: 'input', code: c, signal: 'error.code' };
  if (/^SensitiveContentDetected/i.test(c)) return { side: 'input', code: c, signal: 'error.code' };
  if (/output/i.test(c) && /input/i.test(c) === false) return { side: 'output', code: c, signal: 'error.code' };
  if (/input/i.test(c)) return { side: 'input', code: c, signal: 'error.code' };
  return { side: '', code: c, signal: 'error.code' };
}

function isAuthCode(code, status) {
  if (status === 401) return true;
  return /^(AuthenticationError|Unauthorized|InvalidApiKey|AccessKey|MissingHeader|MCPInvalidCredential|MCPNeedsReauth)$/i.test(code) ||
    /invalid.*key|authentication|unauthorized/i.test(code);
}

function isBillingCode(code, status) {
  if (status === 402) return true;
  return /AccountOverdue|ServiceOverdue|billing/i.test(code);
}

function isRateCode(code, status) {
  if (status === 429) return true;
  return /RateLimit|TooManyRequests|ServerOverloaded|RequestBurstTooFast|QuotaExceeded|RpmRateLimit|TpmRateLimit|IpmRateLimit|ConcurrentRequestsLimit|AccountRateLimit|SetLimitExceeded|SessionQuotaExceeded/i.test(code);
}

function isNotFoundCode(code, status) {
  if (status === 404) return true;
  return /InvalidEndpointOrModel|ModelNotOpen|ModelNotFound|UnsupportedModel|ModelIDAccessDisabled|ResourceNotFound|NotFound\./i.test(code) ||
    /^(NotFound|PathNotFound)$/i.test(code);
}

function isUnavailableCode(code) {
  return /InvalidEndpoint\.ClosedEndpoint|ClosedEndpoint|ModelLoading|NoAvailableService|ServiceConnectionRefused|ServiceNotOpen/i.test(code);
}

function moderationMessage(provider, side) {
  const who = provider === 'ark' ? '被豆包审核拦截' : '被模型服务商内容审核拦截';
  if (side === 'input') return who + '（输入）。接口明确返回了输入内容审核信号，这条没有被当成正常回答。';
  if (side === 'output') return who + '（输出）。接口明确返回了输出内容审核信号，这条没有被当成正常回答。';
  return who + '。接口明确返回了内容审核信号，这条没有被当成正常回答。';
}

function messageFor(kind, opts) {
  opts = opts || {};
  switch (kind) {
    case KIND.moderation: return moderationMessage(opts.provider, opts.side);
    case KIND.auth: return '密钥不对或已失效，请检查 API Key。';
    case KIND.forbidden: return '没有调用权限，可能模型未开通或密钥无此权限。';
    case KIND.billing: return opts.overdue ? '账户欠费或服务已到期，请检查服务商账单。' : '账户余额不足，请检查服务商账单。';
    case KIND.rateLimit: return '请求太快或额度不足，请检查用量后再试。';
    case KIND.notFound: return '模型 ID / 接入点 ID 不对，或还没开通此模型；请复制控制台调用示例中的 model。';
    case KIND.unavailable: return '模型接入点已关闭或暂时不可用。';
    case KIND.badRequest: return '请求参数或模型 ID 不匹配，请确认该模型支持 Chat Completions。';
    case KIND.empty: return '模型没有返回正文，请确认模型支持文本聊天（非仅推理/音频）。';
    case KIND.invalidJson: return '接口没返回可读取的 JSON（HTTP ' + (opts.status || '?') + '），请检查地址。';
    case KIND.timeout: return '接口超时，请检查网络或稍后再试。';
    case KIND.network: return '连不上模型接口，可能没网、地址不对或服务暂不可用。';
    case KIND.program: return '程序处理这次请求时出错，不是已确认的网络中断。';
    case KIND.cancelled: return '已取消。';
    case KIND.server:
    case KIND.unknown:
      return opts.status ? ('服务商暂时没有正常返回（HTTP ' + opts.status + '），请稍后再试。') : '请求失败，原因尚未判定为取消、超时或网络中断。';
    default: return '';
  }
}

/**
 * @param {object} input
 * @param {number} [input.status]
 * @param {object} [input.body]
 * @param {object} [input.choice]
 * @param {string} [input.provider]
 * @param {string} [input.content]
 * @param {Error} [input.networkError]
 * @param {boolean} [input.invalidJson]
 */

/** 白名单字段；永不拷贝 message/stack/cause 对象/URL/密钥。 */
function clipSafeToken(v, n) {
  if (v == null || v === '') return '';
  const s = String(v).replace(/[\r\n\t]/g, ' ').trim();
  if (!s) return '';
  if (/https?:|\/\/|Bearer\s|Authorization|api[_-]?key|=sk-|sk-[A-Za-z0-9_-]{8,}/i.test(s)) return '';
  if (/[/?#@]/.test(s)) return '';
  return s.slice(0, n || 80);
}

function safeErrorFields(err) {
  const cause = err && err.cause && typeof err.cause === 'object' ? err.cause : null;
  return {
    name: clipSafeToken(err && err.name, 80),
    code: clipSafeToken(err && err.code, 80),
    causeCode: clipSafeToken(cause && cause.code, 80),
    causeName: clipSafeToken(cause && cause.name, 80)
  };
}

function thrownCodes(err) {
  const out = [];
  const push = (v) => { if (v != null && v !== '') out.push(String(v)); };
  if (!err || typeof err !== 'object') return out;
  push(err.code); push(err.errno);
  if (err.cause && typeof err.cause === 'object') {
    push(err.cause.code); push(err.cause.errno); push(err.cause.name);
  }
  return out;
}

function messageLooksNetwork(err) {
  const msg = String((err && err.message) || '').trim();
  const causeMsg = String((err && err.cause && err.cause.message) || '');
  if (/^(fetch failed|Failed to fetch|network error)$/i.test(msg)) return true;
  if (/^NetworkError when attempting to fetch resource\.?$/i.test(msg)) return true;
  if (/\bnet::ERR_[A-Z0-9_]+/.test(msg) || /\bnet::ERR_[A-Z0-9_]+/.test(causeMsg)) return true;
  return false;
}

const TIMEOUT_CODE_RE = /^(ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|UND_ERR_ABORTED|ERR_SOCKET_CONNECTION_TIMEOUT|TimeoutError|ERR_CONNECTION_TIMED_OUT)$/i;
const NETWORK_CODE_RE = /^(ECONNREFUSED|ECONNRESET|ECONNABORTED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|EPROTO|EHOSTDOWN|ENETDOWN|UND_ERR_SOCKET|UND_ERR_DESTROYED|UND_ERR_CLOSED|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|UND_ERR_ABORTED|CERT_.+|UNABLE_TO_VERIFY_LEAF_SIGNATURE|ERR_TLS_.+|ERR_SSL_.+|ERR_CERT_.+|ERR_NETWORK|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_TIMED_OUT|ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE|ERR_SOCKET_.+|UND_ERR_.+|ENOTCONN)$/i;

function isAbortLike(err) {
  if (!err) return false;
  if (err.name === 'AbortError' || err.code === 'ABORT_ERR' || err.code === 'ERR_CANCELED') return true;
  if (err.cause && typeof err.cause === 'object' && (err.cause.name === 'AbortError' || err.cause.code === 'ABORT_ERR' || err.cause.code === 'UND_ERR_ABORTED')) return true;
  return false;
}

function isTimeoutCode(err) {
  return thrownCodes(err).some((c) => TIMEOUT_CODE_RE.test(c)) || !!(err && err.name === 'TimeoutError');
}

function isNetworkLike(err) {
  if (!err) return false;
  if (thrownCodes(err).some((c) => NETWORK_CODE_RE.test(c))) return true;
  if (messageLooksNetwork(err)) return true;
  if (err.name === 'NetworkError') return true;
  return false;
}

function isProgramLike(err) {
  if (!err) return false;
  if (isAbortLike(err) || isNetworkLike(err) || isTimeoutCode(err)) return false;
  const name = String(err.name || '');
  if (/^(TypeError|ReferenceError|RangeError|SyntaxError|URIError|EvalError)$/.test(name)) return true;
  if (/^ERR_INVALID_/.test(String(err.code || ''))) return true;
  return false;
}

/** 把抛出异常分成取消 / 超时 / 网络 / 程序 TypeError / 未判定，不再把所有异常都当成断网。 */
function classifyThrown(err, opts) {
  opts = opts || {};
  if (opts.cancelled) return KIND.cancelled;
  if (isAbortLike(err)) return KIND.timeout;
  if (isTimeoutCode(err)) return KIND.timeout;
  if (isNetworkLike(err)) return KIND.network;
  if (isProgramLike(err)) return KIND.program;
  return KIND.unknown;
}

function safeRequestId(id) {
  const s = String(id || '');
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(s) || /^sk-|Bearer/i.test(s)) return '';
  return s;
}

function safeHost(url) {
  try {
    const u = new URL(String(url || ''));
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
    const h = String(u.hostname || '');
    if (!/^[A-Za-z0-9.-]{1,80}$/.test(h) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return '';
    return h;
  } catch (_) {
    return '';
  }
}

function buildDiag(ctx) {
  ctx = ctx || {};
  const fields = safeErrorFields(ctx.err);
  const kind = clipSafeToken(ctx.kind, 40);
  const allowedKind = /^(ok|length|moderation|auth|forbidden|billing|rate_limit|not_found|unavailable|bad_request|empty|invalid_json|timeout|network|program|cancelled|server|unknown)$/;
  return {
    requestId: safeRequestId(ctx.requestId),
    sent: !!ctx.sent,
    cancelled: !!ctx.cancelled,
    elapsedMs: Math.max(0, Math.min(3600000, Math.round(Number(ctx.elapsedMs) || 0))),
    name: fields.name,
    code: fields.code,
    causeCode: fields.causeCode,
    causeName: fields.causeName,
    kind: allowedKind.test(kind) ? kind : '',
    host: safeHost(ctx.url)
  };
}

function diagFooter(diag) {
  if (!diag) return '';
  const bits = ['排错:'];
  if (diag.kind) bits.push('kind=' + diag.kind);
  if (diag.name) bits.push('name=' + diag.name);
  if (diag.code) bits.push('code=' + diag.code);
  if (diag.causeCode) bits.push('cause.code=' + diag.causeCode);
  if (diag.requestId) bits.push('requestId=' + diag.requestId);
  bits.push('sent=' + (diag.sent ? 1 : 0));
  bits.push('cancelled=' + (diag.cancelled ? 1 : 0));
  bits.push((Number(diag.elapsedMs) || 0) + 'ms');
  if (diag.host) bits.push('host=' + diag.host);
  return '（' + bits.join(' ') + '）';
}

function classify(input) {
  const x = input || {};
  const provider = x.provider || '';
  const status = Number(x.status) || 0;
  const body = x.body && typeof x.body === 'object' ? x.body : {};
  const choice = x.choice || (body.choices && body.choices[0]) || null;
  const code = errorCode(body);
  const finishReason = finishReasonOf(choice, body);
  const content = x.content != null ? String(x.content) : choiceContent(choice);
  const base = { provider, status, code, finishReason, content };

  if (x.cancelled) return finish(KIND.cancelled, base);
  if (x.networkError) {
    const kind = classifyThrown(x.networkError, { cancelled: !!x.cancelled });
    return finish(kind, base);
  }
  if (x.invalidJson) return finish(KIND.invalidJson, base);

  const modCode = moderationFromCode(code);
  const filter = /^content_filter$/i.test(finishReason);
  if (modCode || filter) {
    const side = filter ? (modCode && modCode.side) || 'output' : modCode.side;
    const signal = filter && !modCode ? 'finish_reason' : (filter && modCode ? 'error.code+finish_reason' : 'error.code');
    // 方舟官方审核错误码即使调用方没传 provider，也按豆包来写；仅 finish_reason 且未知提供方则写「服务商」。
    const who = provider || (modCode ? 'ark' : '');
    return finish(KIND.moderation, Object.assign({}, base, { side, signal, code: (modCode && modCode.code) || code, provider: who }));
  }

  if (isAuthCode(code, status)) return finish(KIND.auth, base);
  if (isBillingCode(code, status)) {
    return finish(KIND.billing, Object.assign({}, base, { overdue: /Overdue/i.test(code) }));
  }
  if (isRateCode(code, status)) return finish(KIND.rateLimit, base);
  if (isUnavailableCode(code) && status !== 404) return finish(KIND.unavailable, base);
  if (isNotFoundCode(code, status)) return finish(KIND.notFound, base);
  if (status === 403) return finish(KIND.forbidden, base);
  if (status === 400) return finish(KIND.badRequest, base);
  if (status >= 500) return finish(KIND.server, base);
  if (status && status !== 200) return finish(KIND.unknown, base);

  if (!String(content || '').trim()) return finish(KIND.empty, Object.assign({}, base, { signal: finishReason ? 'finish_reason' : '' }));
  if (/^length$/i.test(finishReason)) return finish(KIND.length, Object.assign({}, base, { ok: true, signal: 'finish_reason' }));
  return finish(KIND.ok, Object.assign({}, base, { ok: true }));
}

function finish(kind, base) {
  const ok = kind === KIND.ok || kind === KIND.length;
  const info = {
    ok: ok,
    kind: kind,
    side: base.side || '',
    signal: base.signal || '',
    code: base.code || '',
    finishReason: base.finishReason || '',
    status: base.status || 0,
    provider: base.provider || '',
    overdue: !!base.overdue
  };
  info.message = messageFor(kind, info);
  return info;
}

function publicMeta(info) {
  if (!info) return {};
  const out = { kind: info.kind || '' };
  if (info.side) out.side = info.side;
  if (info.signal) out.signal = info.signal;
  if (info.code) out.errorCode = String(info.code).slice(0, 120);
  if (info.status) out.httpStatus = info.status;
  return out;
}

function userMessage(info) {
  return (info && info.message) || messageFor(KIND.unknown, info || {});
}

function appendLengthNotice(text, info) {
  const raw = String(text || '');
  if (!(info && (info.kind === KIND.length || /^length$/i.test(info.finishReason)))) return raw;
  if (raw.includes('因模型输出长度上限被截断')) return raw;
  return raw + LENGTH_NOTICE;
}

module.exports = {
  KIND,
  LENGTH_NOTICE,
  errorCode,
  finishReasonOf,
  choiceContent,
  moderationFromCode,
  classify,
  classifyThrown,
  safeErrorFields,
  buildDiag,
  diagFooter,
  safeHost,
  safeRequestId,
  publicMeta,
  userMessage,
  appendLengthNotice,
  messageFor
};
