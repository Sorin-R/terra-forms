// Use the validated installation address, never an administrator URL from user-entered fields.
const fitSource = 'TF_FIT_SOURCE'
const platformGuides = [
  [
    'Custom HTML',
    'https://forms.terraconnect.co.uk/docs/#embed',
    'Copy the embed code. Open the page in your site editor and add a custom HTML block.',
    'Paste it where the form should appear, outside any existing form. Publish and check the page.',
  ],
  [
    'WordPress',
    'https://wordpress.org/documentation/article/custom-html/',
    'In the page editor, type /html and choose Custom HTML. Paste the code into the HTML panel.',
    'Preview and update the page. If WordPress removes scripts, turn off automatic height and paste again. If it removes the iframe, use the direct link.',
  ],
  [
    'Elementor',
    'https://elementor.com/help/edit-html-elementor/',
    'Open Edit with Elementor. Drag an HTML widget to the desired position.',
    'Paste the embed code into the widget. Update the page and check the published version.',
  ],
  [
    'Hostinger Website Builder',
    'https://www.hostinger.com/support/6463152-hostinger-ai-builder-manual-mode-how-to-embed-custom-code/',
    'In the editor, open Add elements. Drag Embed code onto the page, select it and choose Enter code.',
    'Paste the code and save. Resize the outer block for desktop and mobile, then update your website.',
  ],
  [
    'Wix',
    'https://support.wix.com/en/article/studio-editor-adding-an-html-iframe-element',
    'Open Add Elements, then Embed Code or Embed & Social. Choose Embed HTML and enter the code.',
    'Apply the change and resize the Wix box on desktop and mobile. Publish. For Embed a Site, paste the direct link instead.',
  ],
  [
    'Shopify',
    'https://help.shopify.com/en/manual/online-store/themes/customizing-themes/theme-editor/customizing-sections',
    'Open Online Store → Themes and edit the theme. Choose the page template and add a Custom Liquid section if available.',
    'Paste the code and save. Check which pages share this template. Use a dedicated template for a single page.',
  ],
]
for (const [name] of platformGuides) $('embedPlatform').add(new Option(name, name))
$('embedPlatform').onchange = () => {
  const [, url, ...steps] = platformGuides[$('embedPlatform').selectedIndex]
  $('embedSteps').replaceChildren()
  for (const step of steps) element($('embedSteps'), 'li', step)
  $('embedHelp').href = url
  $('embedStatus').textContent = ''
}
function embedSize(mobile) {
  $('embedPreview').classList.toggle('compact', mobile)
  $('embedDesktop').setAttribute('aria-pressed', String(!mobile))
  $('embedPhone').setAttribute('aria-pressed', String(mobile))
}
$('embedDesktop').onclick = () => embedSize(false)
$('embedPhone').onclick = () => embedSize(true)
function openEmbed(f) {
  if (f.offline || f.info?.access !== 'web') return
  const url = new URL('./', endpoint(f.url)).href
  const supported = Number.isInteger(f.info.embedHeight)
  const height = supported ? Math.max(400, Math.min(32000, f.info.embedHeight)) : 640
  const fit = $('fitHeight')
  fit.checked = supported
  fit.disabled = !supported
  fit.onchange = () => {
    const auto = supported && fit.checked
    const frame = document.createElement('iframe')
    if (auto) frame.setAttribute('data-terra-fit', '')
    frame.src = url
    frame.title = String(f.title || 'Enquiry form').replace(/[{}<>]/g, '') || 'Enquiry form'
    frame.loading = 'lazy'
    frame.width = '100%'
    frame.height = String(height)
    frame.style.cssText = 'border:0;display:block;width:100%'
    $('embedCode').value =
      frame.outerHTML + (auto ? '\n<' + 'script>' + fitSource + '<' + '/script>' : '')
    $('fitHelp').textContent = !supported
      ? 'This older form supports a fixed height only.'
      : auto
        ? 'Fits changes to the form. Turn off if your editor blocks scripts.'
        : 'Iframe only. Adjust the height in your editor if needed.'
    $('embedStatus').textContent = ''
  }
  fit.onchange()
  $('embedTitle').textContent = f.title
  $('embedLink').value = $('openPublic').href = url
  $('embedPlatform').onchange()
  embedSize(false)
  // Older linked forms do not suppress submission, so never load them in the preview.
  $('embedPreview').hidden = !supported
  $('embedPreview').style.display = supported ? 'block' : 'none'
  $('embedPreview').previousElementSibling.textContent = supported
    ? 'Try the fields here. Submissions and checkout are disabled in this preview.'
    : 'Live preview requires a form installed with Manager 3.4 or later. Open the live form to check its layout.'
  if (supported) $('embedPreview').src = url + '?tf-preview=1'
  $('embedDialog').showModal()
  $('embedDialog').scrollTop = 0
}
async function copyFormValue(id, label) {
  const input = $(id)
  try {
    await navigator.clipboard.writeText(input.value)
    $('embedStatus').textContent = label + ' copied.'
  } catch {
    input.focus()
    input.select()
    $('embedStatus').textContent = 'Text selected. Use Copy on your device or press Ctrl+C or ⌘C.'
  }
}
$('copyEmbed').onclick = () => copyFormValue('embedCode', 'Embed code')
$('copyLink').onclick = () => copyFormValue('embedLink', 'Direct link')
$('closeEmbed').onclick = () => $('embedDialog').close()
$('embedDialog').onclose = () => {
  $('embedPreview').removeAttribute('src')
  $('embedCode').value = $('embedLink').value = ''
  $('openPublic').removeAttribute('href')
}
