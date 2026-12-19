// This little script runs on the visitor's website immediately after the iframe.
;(() => {
  const frame = document.currentScript?.previousElementSibling
  if (!frame?.matches('iframe[data-terra-fit]')) return
  const origin = new URL(frame.src).origin
  function resize(event) {
    if (!frame.isConnected) return window.removeEventListener('message', resize)
    if (event.origin !== origin || event.source !== frame.contentWindow) return
    const data = event.data
    if (data?.type !== 'terra-forms:height' || !Number.isInteger(data.height)) return
    if (data.height >= 80 && data.height <= 32000) frame.style.height = data.height + 'px'
  }
  window.addEventListener('message', resize)
  const measure = () => frame.contentWindow?.postMessage('terra-forms:measure', origin)
  frame.addEventListener('load', measure)
})()
