import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { decodePng, encodePng, crop, resize } from './slice-ui-assets.mjs';

// Only this new manifest and its explicitly listed new outputs are managed here.
// Usage: node scripts/prepare-survival-assets.mjs [prepare|check] [asset-id ...]
const root = fileURLToPath(new URL('../', import.meta.url));
const manifestPath = path.join(root, 'public/assets/images/maps/artwork.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const mode = process.argv[2] ?? 'prepare';
const selected = new Set(process.argv.slice(3));
if (!['prepare', 'check'].includes(mode)) throw new Error('Use prepare or check');
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
function local(relative) {
  const result = path.resolve(root, relative);
  if ((!relative.startsWith('public/assets/images/') && !relative.startsWith('vibe_images/')) || !result.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`Not an asset path: ${relative}`);
  }
  return result;
}

// Same first-row background measurement as prepare-title-assets.mjs; do not
// import that script because its top-level code would rewrite the old titles.
function measureBackground(image, row = 0) {
  const background = [0, 0, 0];
  for (let x = 0; x < image.width; x++) {
    for (let c = 0; c < 3; c++) background[c] += image.data[(row * image.width + x) * 4 + c] / image.width;
  }
  return background;
}
function unmatte(image, pixel, alpha, background) {
  const i = pixel * 4;
  image.data[i + 3] = Math.round(alpha * image.data[i + 3]);
  if (alpha > 0 && alpha < 1) {
    for (let c = 0; c < 3; c++) {
      image.data[i + c] = Math.max(0, Math.min(255, (image.data[i + c] - background[c] * (1 - alpha)) / alpha));
    }
  }
  if (image.data[i + 3] === 0) image.data.fill(0, i, i + 4);
}
function removeTitleBackground(image) {
  // Same scanline-average algorithm, sampled 8px inward: one generated source
  // has a pale 1px canvas-edge artifact. All titles were visually checked to
  // have large empty top/bottom margins, so those 8px strips contain no art.
  const background = measureBackground(image, 8);
  image.data.fill(0, 0, image.width * 8 * 4);
  image.data.fill(0, (image.height - 8) * image.width * 4);
  const cutoff = Math.min(170, Math.min(background[0], background[2]) - background[1] - 20);
  if (cutoff <= 90) throw new Error('Title background is not suitable magenta');
  for (let p = 0; p < image.width * image.height; p++) {
    const i = p * 4;
    const spill = Math.min(image.data[i], image.data[i + 2]) - image.data[i + 1];
    // These new headings contain no purple paint. A lower spill floor than
    // the old mixed-color titles removes the visible pink 1px fringe safely.
    const alpha = spill <= 15 ? 1 : Math.max(0, 1 - (spill - 15) / (cutoff - 15));
    unmatte(image, p, alpha, background);
  }
  // Very low-alpha unmatting can amplify RGB noise into cyan/green speckles.
  // Borrow nearby solid foreground RGB while preserving the computed coverage.
  const edgeColorCorrections = bleedForegroundColors(image);
  return { method: 'measured-magenta-title-unmatte', background, cutoff, spillFloor: 15, sampleRow: 8, ignoredEmptyBorderRows: 8, edgeColorCorrections, reference: 'scripts/prepare-title-assets.mjs' };
}

// Landmark removal is NOT a global color key. Only near-background pixels
// connected to the outside are removed; foreground flames and enclosed colors
// are not selected by hue. A narrow antialiased boundary is then un-matted.
function removeLandmarkBackground(image, includeEnclosedBackground = false) {
  // Only the reviewed brown/green thorn sprite uses chroma removal for its
  // numerous tiny enclosed gaps. Fire and lava never enter this branch.
  if (includeEnclosedBackground) {
    return { ...removeTitleBackground(image), method: 'reviewed-thorns-measured-magenta-unmatte', reviewedNoMagentaForeground: true };
  }
  const background = measureBackground(image);
  const count = image.width * image.height;
  const outside = new Uint8Array(count);
  const queue = new Int32Array(count);
  let start = 0, end = 0;
  const distance = p => Math.hypot(...background.map((v, c) => image.data[p * 4 + c] - v));
  const enqueue = p => {
    if (!outside[p] && (image.data[p * 4 + 3] === 0 || distance(p) < 110)) {
      outside[p] = 1;
      queue[end++] = p;
    }
  };
  for (let x = 0; x < image.width; x++) { enqueue(x); enqueue((image.height - 1) * image.width + x); }
  for (let y = 0; y < image.height; y++) { enqueue(y * image.width); enqueue((y + 1) * image.width - 1); }
  while (start < end) {
    const p = queue[start++], x = p % image.width;
    if (x > 0) enqueue(p - 1);
    if (x < image.width - 1) enqueue(p + 1);
    if (p >= image.width) enqueue(p - image.width);
    if (p < count - image.width) enqueue(p + image.width);
  }
  for (let p = 0; p < count; p++) {
    if (outside[p]) unmatte(image, p, 0, background);
  }
  // Pixels just inside the cut edge can contain magenta antialiasing. Limit
  // correction to the boundary and exclude yellow/orange fire by blue content.
  for (let p = 0; p < count; p++) {
    if (outside[p]) continue;
    const x = p % image.width;
    const near = (x > 0 && outside[p - 1]) || (x + 1 < image.width && outside[p + 1]) ||
      (p >= image.width && outside[p - image.width]) || (p + image.width < count && outside[p + image.width]);
    if (!near) continue;
    const i = p * 4;
    const spill = Math.min(image.data[i], image.data[i + 2]) - image.data[i + 1];
    if (spill > 40) unmatte(image, p, Math.max(0.05, 1 - spill / 255), background);
  }
  const edgeColorCorrections = bleedForegroundColors(image);
  return { method: 'edge-connected-measured-background-unmatte', background, distanceThreshold: 110, outsidePixels: end, includeEnclosedBackground, edgeColorCorrections, globalColorKey: false };
}
function bleedForegroundColors(image) {
  const original = Buffer.from(image.data);
  let corrections = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const i = (y * image.width + x) * 4;
    if (!original[i + 3] || original[i + 3] === 255) continue;
    let atBoundary = false;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (x + dx < 0 || x + dx >= image.width || y + dy < 0 || y + dy >= image.height) continue;
      if (original[((y + dy) * image.width + x + dx) * 4 + 3] < 128) atBoundary = true;
    }
    if (!atBoundary) continue;
    let nearest = -1, best = Infinity;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      if (x + dx < 0 || x + dx >= image.width || y + dy < 0 || y + dy >= image.height) continue;
      const j = ((y + dy) * image.width + x + dx) * 4;
      const distance = dx * dx + dy * dy;
      if (original[j + 3] === 255 && distance < best) { nearest = j; best = distance; }
    }
    if (nearest >= 0) {
      original.copy(image.data, i, nearest, nearest + 3);
    } else if (original[i + 3] < 128) {
      image.data.fill(0, i, i + 4);
    }
    corrections++;
  }
  return corrections;
}
function alphaBounds(image) {
  let left = image.width, top = image.height, right = -1, bottom = -1;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    if (image.data[(y * image.width + x) * 4 + 3] > 0) {
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error('Empty foreground');
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
function metrics(image, transparent) {
  let clear = 0, partial = 0, solid = 0, edge = 0, magenta = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const i = (y * image.width + x) * 4, a = image.data[i + 3];
    if (!a) clear++; else if (a < 255) partial++; else solid++;
    if (a && (x === 0 || y === 0 || x === image.width - 1 || y === image.height - 1)) edge++;
    if (a > 128 && Math.min(image.data[i], image.data[i + 2]) - image.data[i + 1] > 100) magenta++;
  }
  if (transparent && (!clear || edge || magenta)) throw new Error(`Invalid transparent edge: clear=${clear}, edge=${edge}, magenta=${magenta}`);
  if (!transparent && (clear || partial)) throw new Error('Unexpected transparency in background');
  return { transparentPixels: clear, antialiasedPixels: partial, opaquePixels: solid, nontransparentEdgePixels: edge, magentaSpillPixels: magenta };
}

function validateWarmCore(asset, original, output, rect) {
  if (!['landmark-campfire-v1', 'landmark-vent-v1'].includes(asset.id)) return null;
  let sampled = 0, removed = 0;
  for (let y = 0; y < original.height; y++) for (let x = 0; x < original.width; x++) {
    const i = (y * original.width + x) * 4;
    if (original.data[i] <= 180 || original.data[i + 1] <= 90 || original.data[i + 2] >= 80 || original.data[i + 3] <= 250) continue;
    sampled++;
    const ox = x - rect.x, oy = y - rect.y;
    if (ox < 0 || oy < 0 || ox >= output.width || oy >= output.height || output.data[(oy * output.width + ox) * 4 + 3] < 128) removed++;
  }
  if (!sampled || removed) throw new Error(`Fire/lava core lost: ${asset.id} ${removed}/${sampled}`);
  return { sampledWarmCorePixels: sampled, removedWarmCorePixels: removed };
}

let processed = 0;
for (const asset of manifest.assets) {
  if (selected.size && !selected.has(asset.id)) continue;
  processed++;
  const sourceBuffer = readFileSync(local(asset.source));
  const source = decodePng(sourceBuffer);
  const transparent = ['title', 'landmark'].includes(asset.kind);
  if (mode === 'prepare') {
    let result, removal = null;
    if (asset.kind === 'landscape') {
      const unit = Math.min(Math.floor(source.width / 16), Math.floor(source.height / 9));
      result = crop(source, { x: Math.floor((source.width - unit * 16) / 2), y: Math.floor((source.height - unit * 9) / 2), w: unit * 16, h: unit * 9 }, 0);
    } else if (asset.kind === 'card') {
      if (source.width * 3 !== source.height * 2) throw new Error(`Card must be 2:3: ${asset.id}`);
      result = crop(source, { x: 0, y: 0, w: source.width, h: source.height }, 0);
    } else if (transparent) {
      removal = asset.kind === 'title' ? removeTitleBackground(source) : removeLandmarkBackground(source, asset.includeEnclosedBackground === true);
      result = crop(source, alphaBounds(source), 8);
    } else throw new Error(`Unsupported kind: ${asset.kind}`);
    const sourceCrop = { x: result.x, y: result.y, width: result.width, height: result.height, padding: transparent ? 8 : 0 };
    if (asset.runtimeSize) result = resize(result, asset.runtimeSize.width, asset.runtimeSize.height);
    let normalizedAlphaPixels = 0;
    if (!transparent) {
      // Image-to-image PNGs can contain incidental alpha 243..254. These are
      // complete painted backgrounds, not cutouts; retain RGB and make opaque.
      for (let i = 3; i < result.data.length; i += 4) {
        if (result.data[i] < 240) throw new Error(`Unexpected transparent backdrop: ${asset.id}`);
        if (result.data[i] < 255) normalizedAlphaPixels++;
        result.data[i] = 255;
      }
    }
    const qa = metrics(result, transparent);
    const warmCore = validateWarmCore(asset, decodePng(sourceBuffer), result, result);
    if (warmCore) Object.assign(qa, warmCore);
    const outputBuffer = encodePng(result.width, result.height, result.data);
    const outputPath = local(asset.file);
    if (existsSync(outputPath) && asset.sha256 && hash(readFileSync(outputPath)) !== asset.sha256) {
      throw new Error(`Output was changed externally: ${asset.file}`);
    }
    if (existsSync(outputPath) && !asset.sha256 && hash(readFileSync(outputPath)) !== hash(outputBuffer)) {
      throw new Error(`Refusing unowned output: ${asset.file}`);
    }
    writeFileSync(outputPath, outputBuffer);
    Object.assign(asset, {
      sourceWidth: source.width, sourceHeight: source.height, sourceSha256: hash(sourceBuffer),
      width: result.width, height: result.height,
      crop: sourceCrop, backgroundRemoval: removal, normalizedAlphaPixels, sha256: hash(outputBuffer), pixelValidation: qa
    });
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  } else {
    const outputBuffer = readFileSync(local(asset.file));
    const output = decodePng(outputBuffer);
    if (hash(sourceBuffer) !== asset.sourceSha256 || hash(outputBuffer) !== asset.sha256) throw new Error(`Hash mismatch: ${asset.id}`);
    if (output.width !== asset.width || output.height !== asset.height) throw new Error(`Size mismatch: ${asset.id}`);
    if (asset.kind === 'landscape' && output.width * 9 !== output.height * 16) throw new Error(`Not 16:9: ${asset.id}`);
    if (asset.kind === 'card' && output.width * 3 !== output.height * 2) throw new Error(`Not 2:3: ${asset.id}`);
    if (!asset.prompt || asset.generator !== 'ImageGen' || !asset.version) throw new Error(`Missing provenance: ${asset.id}`);
    metrics(output, transparent);
    validateWarmCore(asset, source, output, asset.crop);
    for (const reference of [...(asset.references ?? []), ...(asset.generationHistory ?? []).flatMap(item => [item.source, ...(item.references ?? [])])]) {
      if (!existsSync(local(reference))) throw new Error(`Missing reference: ${reference}`);
    }
  }
  console.log(`${mode}: ${asset.id} ${asset.width}x${asset.height} ${asset.text ?? ''}`);
}
if (!processed) throw new Error('No matching assets');
if (mode === 'prepare') writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${processed} assets ${mode === 'prepare' ? 'prepared' : 'validated'}.`);
