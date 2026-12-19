import fs from 'fs';
import path from 'path';
import { renderAsync } from '@resvg/resvg-js';

async function generate() {
  const svgPath = path.join(process.cwd(), 'public', 'logo.svg');
  const svgBuffer = fs.readFileSync(svgPath);

  const tauriIconsDir = path.join(process.cwd(), 'src-tauri', 'icons');
  if (!fs.existsSync(tauriIconsDir)) {
    fs.mkdirSync(tauriIconsDir, { recursive: true });
  }

  const sizes = [512, 256, 192, 128, 64, 32, 16];

  for (const size of sizes) {
    const resvg = await renderAsync(svgBuffer, {
      fitTo: {
        mode: 'width',
        value: size,
      },
    });

    const pngBuffer = resvg.asPng();
    const publicPath = path.join(process.cwd(), 'public', `logo-${size}x${size}.png`);
    fs.writeFileSync(publicPath, pngBuffer);

    if (size === 512) {
      fs.writeFileSync(path.join(tauriIconsDir, 'icon.png'), pngBuffer);
      fs.writeFileSync(path.join(tauriIconsDir, '512x512.png'), pngBuffer);
    } else if (size === 256) {
      fs.writeFileSync(path.join(tauriIconsDir, '128x128@2x.png'), pngBuffer);
      fs.writeFileSync(path.join(tauriIconsDir, 'icon.ico'), pngBuffer);
      fs.writeFileSync(path.join(tauriIconsDir, 'icon.icns'), pngBuffer);
    } else if (size === 128) {
      fs.writeFileSync(path.join(tauriIconsDir, '128x128.png'), pngBuffer);
    } else if (size === 32) {
      fs.writeFileSync(path.join(tauriIconsDir, '32x32.png'), pngBuffer);
    }
    console.log(`Generated: ${publicPath} (${size}x${size})`);
  }

  // Generate 180x180 PNG apple-touch-icon for iOS Safari with solid dark background
  const rawSvgString = svgBuffer.toString('utf8');
  const innerSvgContent = rawSvgString
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');

  const appleSvg = `<svg width="180" height="180" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="100" height="100" fill="#111827" />
    <g transform="translate(8, 8) scale(0.84)">${innerSvgContent}</g>
  </svg>`;
  const applePng = (await renderAsync(Buffer.from(appleSvg, 'utf8'), {
    fitTo: { mode: 'width', value: 180 },
  })).asPng();
  const applePath = path.join(process.cwd(), 'public', 'apple-touch-icon.png');
  fs.writeFileSync(applePath, applePng);
  console.log(`Generated: ${applePath} (180x180)`);

  // Generate 512x512 maskable icon with 15% safe-zone padding on full-bleed #111827 canvas
  const maskableSvg = `<svg width="512" height="512" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="100" height="100" fill="#111827" />
    <g transform="translate(15, 15) scale(0.70)">${innerSvgContent}</g>
  </svg>`;
  const maskablePng = (await renderAsync(Buffer.from(maskableSvg, 'utf8'), {
    fitTo: { mode: 'width', value: 512 },
  })).asPng();
  const maskablePath = path.join(process.cwd(), 'public', 'pwa-maskable-512x512.png');
  fs.writeFileSync(maskablePath, maskablePng);
  console.log(`Generated: ${maskablePath} (512x512 maskable with 15% safe zone)`);
}

generate().catch((err) => {
  console.error(err);
  process.exit(1);
});
