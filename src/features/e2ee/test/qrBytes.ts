import jsQR from 'jsqr';

const QUIET = 4;
const SCALE = 4;

export const bytesOfQr = (modules: string | null | undefined) => {
  if (!modules) throw new Error('no code is shown');
  const side = Math.round(Math.sqrt(modules.length));
  const pixels = (side + QUIET * 2) * SCALE;
  const image = new Uint8ClampedArray(pixels * pixels * 4).fill(255);
  for (let index = 0; index < side * side; index += 1) {
    if (modules[index] !== '1') continue;
    const left = (QUIET + (index % side)) * SCALE;
    const top = (QUIET + Math.floor(index / side)) * SCALE;
    for (let y = top; y < top + SCALE; y += 1) {
      for (let x = left; x < left + SCALE; x += 1) image.fill(0, (y * pixels + x) * 4, (y * pixels + x) * 4 + 3);
    }
  }
  const code = jsQR(image, pixels, pixels);
  if (!code) throw new Error('the code cannot be read');
  return new Uint8Array(code.binaryData);
};
