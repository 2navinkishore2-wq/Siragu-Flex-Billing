// Generates every icon/splash asset from the supplied Siragu dove logo.
// Usage: npm run icons
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const ROOT = process.cwd();
const SQUARE = path.join(
  ROOT,
  '.cloud-attachments',
  '44cdcdea8d3690874f332c720346bb6bd073557e874e8711838259f8c0706f11.webp',
);
const WIDE = path.join(
  ROOT,
  '.cloud-attachments',
  '95ce208837653f16874333de417b77af58b2596994984313a046b614cd7c55c5.webp',
);

const ADMIN = '#F0F9FF';

async function ensure(dir) {
  await mkdir(dir, { recursive: true });
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

const square = () =>
  sharp(SQUARE).resize(1024, 1024, { fit: 'contain', background: '#ffffff' }).png();

async function main() {
  await ensure(path.join(ROOT, 'public'));
  await ensure(path.join(ROOT, 'build'));
  await ensure(path.join(ROOT, 'resources', 'android'));

  // App logo used across the UI and invoices (unmodified artwork, just resized).
  await sharp(SQUARE).resize(512, 512, { fit: 'contain', background: '#ffffff' }).png().toFile('public/logo.png');
  await sharp(SQUARE).resize(192, 192, { fit: 'contain', background: '#ffffff' }).png().toFile('public/icon-192.png');
  await sharp(SQUARE).resize(512, 512, { fit: 'contain', background: '#ffffff' }).png().toFile('public/icon-512.png');

  // Windows installer / window icon.
  await square().toFile('build/icon.png');
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoBuffers = await Promise.all(
    icoSizes.map((size) => sharp(SQUARE).resize(size, size, { fit: 'contain', background: '#ffffff' }).png().toBuffer()),
  );
  await writeFile('build/icon.ico', await pngToIco(icoBuffers));

  // Horizontal wordmark (dove + Tamil name + address/phone) for the login screen.
  const wideMeta = await sharp(WIDE).metadata();
  if (wideMeta.width && wideMeta.width > 1000) {
    await sharp(WIDE).resize({ width: 1000 }).png().toFile('public/logo-wordmark.png');
  } else {
    await sharp(WIDE).png().toFile('public/logo-wordmark.png');
  }

  // Splash artwork: logo centred on the app background colour.
  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: ADMIN },
  })
    .composite([
      {
        input: await sharp(SQUARE).resize(640, 640, { fit: 'contain', background: '#ffffff' }).png().toBuffer(),
        gravity: 'center',
      },
    ])
    .png()
    .toFile('public/splash.png');

  // Android launcher icons (legacy + adaptive foreground).
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [density, scale] of Object.entries(densities)) {
    const legacy = Math.round(48 * scale);
    const fgSize = Math.round(108 * scale);
    const inner = Math.round(fgSize * 0.62);
    const dir = path.join(ROOT, 'resources', 'android', `mipmap-${density}`);
    await ensure(dir);
    const legacyBuffer = await sharp(SQUARE)
      .resize(legacy, legacy, { fit: 'contain', background: '#ffffff' })
      .png()
      .toBuffer();
    await writeFile(path.join(dir, 'ic_launcher.png'), legacyBuffer);
    await writeFile(path.join(dir, 'ic_launcher_round.png'), legacyBuffer);

    const foreground = await sharp({
      create: { width: fgSize, height: fgSize, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: await sharp(SQUARE).resize(inner, inner, { fit: 'contain', background: '#ffffff' }).png().toBuffer(),
          gravity: 'center',
        },
      ])
      .png()
      .toBuffer();
    await writeFile(path.join(dir, 'ic_launcher_foreground.png'), foreground);
  }

  await writeFile(
    path.join(ROOT, 'resources', 'android', 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F0F9FF</color>\n</resources>\n`,
  );

  // If the Capacitor Android project already exists, copy icons into it.
  const androidRes = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
  if (await exists(androidRes)) {
    for (const density of Object.keys(densities)) {
      const target = path.join(androidRes, `mipmap-${density}`);
      await ensure(target);
      for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
        const source = path.join(ROOT, 'resources', 'android', `mipmap-${density}`, file);
        await writeFile(path.join(target, file), await sharp(source).png().toBuffer());
      }
    }
    const values = path.join(androidRes, 'values');
    await ensure(values);
    await writeFile(
      path.join(values, 'ic_launcher_background.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F0F9FF</color>\n</resources>\n',
    );
    console.log('Android launcher icons copied into android/app/src/main/res');
  } else {
    console.log('Android project not found yet; icons are ready in resources/android');
  }

  console.log('Icons, splash and wordmark generated.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
