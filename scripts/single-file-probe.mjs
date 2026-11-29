// The shipped build keeps `window.game` development-only, so the single-file evidence is gathered
// from the DOM, the inlined asset map and screenshot frame analysis instead of scene internals.
export function createSetupProbe() {
  return `(async () => {
  const assets = window.__singleFileAssets || {};
  const entries = Object.entries(assets);
  const extensions = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
  const images = entries.filter(([name]) => name.startsWith('assets/images/') && extensions.some(ext => name.toLowerCase().endsWith('.' + ext)));
  const broken = [];
  const dimensions = {};
  for (const [name, uri] of images) {
    const image = new Image();
    image.src = uri;
    try {
      await image.decode();
      dimensions[name] = [image.naturalWidth, image.naturalHeight];
    } catch (error) {
      broken.push({ name, reason: String(error && error.message || error) });
    }
  }
  const canvas = document.querySelector('canvas');
  const texts = [...document.querySelectorAll('noscript, p, h1, h2')].map(node => node.textContent.trim()).filter(Boolean);
  return { assetEntries: entries.length, deliveredImages: images.length, brokenImages: broken,
    mapKeys: entries.length ? Object.keys(assets).slice(0, 3) : [],
    sampleSizes: Object.fromEntries(Object.entries(dimensions).slice(0, 3)),
    canvas: canvas ? { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, webgl: !!canvas.getContext } : null,
    title: document.title, domTexts: texts };
})()`;
}

export function createFrameProbe(base64, slot, against) {
  return `(async () => {
  const image = new Image();
  image.src = 'data:image/png;base64,${base64}';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  const slots = window.__singleFileFrames = window.__singleFileFrames || {};
  const previous = ${JSON.stringify(against || '')} ? slots[${JSON.stringify(against)}] : null;
  const colors = new Set();
  const stride = 7;
  let sampled = 0, changed = 0, luminance = 0;
  for (let offset = 0; offset < frame.data.length; offset += 4 * stride) {
    const red = frame.data[offset], green = frame.data[offset + 1], blue = frame.data[offset + 2];
    colors.add(((red >> 2) << 12) | ((green >> 2) << 6) | (blue >> 2));
    luminance += red + green + blue;
    sampled += 1;
    if (previous) {
      const delta = Math.abs(red - previous.data[offset]) + Math.abs(green - previous.data[offset + 1]) + Math.abs(blue - previous.data[offset + 2]);
      if (delta > 30) changed += 1;
    }
  }
  slots[${JSON.stringify(slot)}] = frame;
  return { width: canvas.width, height: canvas.height, colors: colors.size, sampled,
    changed: previous ? changed : null, changedRatio: previous ? Number((changed / sampled).toFixed(4)) : null,
    averageLuminance: Math.round(luminance / (sampled * 3)) };
})()`;
}
