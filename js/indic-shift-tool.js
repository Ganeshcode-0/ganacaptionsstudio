(function initIndicShiftTool(globalScope) {
  'use strict';

  function byId(id) {
    return document.getElementById(id);
  }

  function init() {
    const modal = byId('modalIndicShift');
    const openButton = byId('btnOpenIndicShift');
    const closeButton = byId('btnCloseIndicShift');
    const textInput = byId('indicShiftText');
    const modelSelect = byId('indicShiftModel');
    const analyzeButton = byId('btnAnalyzeIndicShift');
    const copyButton = byId('btnCopyIndicShiftIds');
    const status = byId('indicShiftStatus');
    const resultPanel = byId('indicShiftResult');
    const tokenIdsOutput = byId('indicShiftTokenIds');
    const charCountOutput = byId('indicShiftInputCount');

    if (!modal || !openButton || !textInput || !analyzeButton) return;

    function setStatus(message, isError = false) {
      if (!status) return;
      status.textContent = message;
      status.classList.toggle('text-rose-300', Boolean(isError));
      status.classList.toggle('text-slate-400', !isError);
    }

    function open() {
      modal.classList.remove('hidden');
      setStatus('Pasted text is analyzed only when you press Analyze.');
      textInput.focus();
    }

    function close() {
      modal.classList.add('hidden');
    }

    openButton.addEventListener('click', open);
    closeButton?.addEventListener('click', close);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.classList.contains('hidden')) close();
    });

    textInput.addEventListener('input', () => {
      const count = Array.from(textInput.value).length;
      if (charCountOutput) charCountOutput.textContent = `${count.toLocaleString()} / 12,000 characters`;
      analyzeButton.disabled = count === 0 || count > 12000;
      analyzeButton.classList.toggle('opacity-50', analyzeButton.disabled);
      if (count > 12000) setStatus('Text exceeds the 12,000-character limit.', true);
      else if (count === 0) setStatus('Paste a Telugu, Tenglish, Hindi, Tamil or English text sample.');
      else setStatus('Ready to analyze.');
    });

    async function authorizedRequest(url, options) {
      const auth = globalScope.ganaAuth;
      let token = auth?.getAccessToken?.();
      if (!token) throw new Error('Sign in with Google before using Indic Shift.');

      const send = (accessToken) => fetch(url, {
        ...options,
        headers: {
          ...(options?.headers || {}),
          Authorization: `Bearer ${accessToken}`
        }
      });

      let response = await send(token);
      if (response.status === 401 && typeof auth?.refreshSession === 'function') {
        await auth.refreshSession();
        token = auth.getAccessToken();
        if (!token) throw new Error('Your session expired. Sign in again.');
        response = await send(token);
      }
      return response;
    }

    function renderResult(result) {
      byId('indicShiftMetricModel').textContent = result.tokenizerName || `Indic Shift ${result.model}`;
      byId('indicShiftMetricTokens').textContent = Number(result.tokenCount || 0).toLocaleString();
      byId('indicShiftMetricVocab').textContent = Number(result.vocabSize || 0).toLocaleString();
      byId('indicShiftMetricChars').textContent = Number(result.characterCount || 0).toLocaleString();
      byId('indicShiftMetricBytes').textContent = Number(result.utf8Bytes || 0).toLocaleString();
      byId('indicShiftMetricRoundTrip').textContent = result.exactRoundTrip ? 'Exact match' : 'Mismatch';
      const ids = Array.isArray(result.tokenIdsPreview) ? result.tokenIdsPreview : [];
      const suffix = result.tokenIdsTruncated ? ' … (preview limited to first 32 IDs)' : '';
      tokenIdsOutput.textContent = ids.length ? ids.join(', ') + suffix : 'No token IDs';
      copyButton.dataset.copyText = ids.join(', ');
      copyButton.disabled = ids.length === 0;
      resultPanel.classList.remove('hidden');
    }

    analyzeButton.addEventListener('click', async () => {
      const text = textInput.value;
      const model = modelSelect?.value || '262k';
      const count = Array.from(text).length;
      if (!text.trim()) {
        setStatus('Paste some text before analyzing.', true);
        return;
      }
      if (count > 12000) {
        setStatus('Text exceeds the 12,000-character limit.', true);
        return;
      }

      const apiBase = String(globalScope.GANA_CONFIG?.apiBaseUrl || '').replace(/\/+$/, '');
      if (!apiBase) {
        setStatus('The Gana API URL is not configured.', true);
        return;
      }

      analyzeButton.disabled = true;
      analyzeButton.textContent = 'Analyzing…';
      setStatus('Tokenizing text with Indic Shift…');
      resultPanel.classList.add('hidden');

      try {
        const response = await authorizedRequest(`${apiBase}/api/indic-shift/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, model })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success || !payload.result) {
          throw new Error(payload?.error?.message || `Indic Shift analysis failed (HTTP ${response.status}).`);
        }
        renderResult(payload.result);
        setStatus('Analysis complete. The original text was not changed.');
      } catch (error) {
        setStatus(error?.message || 'Indic Shift analysis failed.', true);
      } finally {
        analyzeButton.disabled = !textInput.value.trim() || Array.from(textInput.value).length > 12000;
        analyzeButton.textContent = 'Analyze text';
        analyzeButton.classList.toggle('opacity-50', analyzeButton.disabled);
      }
    });

    copyButton?.addEventListener('click', async () => {
      const value = copyButton.dataset.copyText || '';
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        setStatus('Token ID preview copied.');
      } catch (_) {
        setStatus('Clipboard access was blocked by this browser.', true);
      }
    });

    // Indic Shift is a tokenizer, not speech recognition: it does not change transcription accuracy.
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
