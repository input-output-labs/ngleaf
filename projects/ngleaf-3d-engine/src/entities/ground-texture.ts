import { ICanvasRenderingContext } from '@babylonjs/core/Engines/ICanvas';
import { GroundMaterial } from './ground-material';

const TEXTURE_SIZE = 512;

export function groundTextureSize(): number {
  return TEXTURE_SIZE;
}

export function paintGround(ctx: ICanvasRenderingContext, material: GroundMaterial): void {
  ctx.globalAlpha = 1;
  switch (material.pattern) {
    case 'parking':
      paintParking(ctx);
      break;
    case 'highway':
      paintHighway(ctx);
      break;
    case 'heliport':
      paintHelipad(ctx);
      break;
    case 'grass':
      paintGrass(ctx);
      break;
    case 'tiles':
      paintTiles(ctx);
      break;
    case 'planks':
      paintPlanks(ctx);
      break;
    case 'asphalt':
      paintAsphalt(ctx, material.color);
      break;
    case 'concrete':
      paintConcrete(ctx);
      break;
    case 'gravel':
      paintGravel(ctx);
      break;
    case 'sand':
      paintSand(ctx);
      break;
    case 'water':
      paintWater(ctx);
      break;
  }
}

function paintAsphalt(ctx: ICanvasRenderingContext, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(7);
  for (let index = 0; index < 1600; index += 1) {
    ctx.fillStyle = random() > 0.55 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.14)';
    const speck = 1 + random() * 2.2;
    ctx.fillRect(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, speck, speck);
  }
}

function paintParking(ctx: ICanvasRenderingContext): void {
  paintAsphalt(ctx, '#3A3E43');
  const px = (meters: number) => meters / 10 * TEXTURE_SIZE;
  ctx.strokeStyle = '#F4F1EA';
  ctx.lineWidth = px(0.12);
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(0, px(0.08));
  ctx.lineTo(TEXTURE_SIZE, px(0.08));
  for (let along = 0; along < 10; along += 2.5) {
    ctx.moveTo(px(along), px(0.08));
    ctx.lineTo(px(along), px(4.45));
    ctx.moveTo(px(along), px(5.55));
    ctx.lineTo(px(along), TEXTURE_SIZE);
  }
  ctx.stroke();
}

function paintHighway(ctx: ICanvasRenderingContext): void {
  paintAsphalt(ctx, '#3A3E43');
  const px = (meters: number) => meters / 8 * TEXTURE_SIZE;
  ctx.fillStyle = '#F4F1EA';
  ctx.fillRect(px(0.28), 0, px(0.14), TEXTURE_SIZE);
  ctx.fillRect(px(7.58), 0, px(0.14), TEXTURE_SIZE);
  const dash = px(1.6);
  const gap = px(1.3);
  for (let along = 0; along < TEXTURE_SIZE; along += dash + gap) {
    ctx.fillRect(px(4) - px(0.08), along, px(0.16), dash);
  }
}

function paintHelipad(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#2A2F34';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(11);
  for (let index = 0; index < 900; index += 1) {
    ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.16)';
    const speck = 1 + random() * 2;
    ctx.fillRect(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, speck, speck);
  }
  ctx.strokeStyle = '#F5C518';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(256, 256, 214, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 188, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#F5C518';
  const bar = 42;
  const width = 168;
  const height = 236;
  const left = 256 - width / 2;
  const top = 256 - height / 2;
  ctx.fillRect(left, top, bar, height);
  ctx.fillRect(left + width - bar, top, bar, height);
  ctx.fillRect(left, 256 - bar / 2, width, bar);
}

function paintGrass(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#4E8734';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(3);
  for (let index = 0; index < 520; index += 1) {
    ctx.fillStyle = random() > 0.5 ? 'rgba(156, 198, 78, 0.45)' : 'rgba(28, 72, 22, 0.35)';
    ctx.beginPath();
    ctx.arc(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, 6 + random() * 22, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintTiles(ctx: ICanvasRenderingContext): void {
  const count = 4;
  const grout = TEXTURE_SIZE * 0.018;
  const cell = TEXTURE_SIZE / count;
  const colors = ['#E8D9C6', '#F4E7D6', '#DCCFBB', '#EFE2D0'];
  ctx.fillStyle = '#8A8074';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      ctx.fillStyle = colors[(column + row * 3) % colors.length];
      ctx.fillRect(
        column * cell + grout / 2,
        row * cell + grout / 2,
        cell - grout,
        cell - grout,
      );
    }
  }
}

function paintPlanks(ctx: ICanvasRenderingContext): void {
  const count = 8;
  const gap = TEXTURE_SIZE * 0.014;
  const plank = TEXTURE_SIZE / count;
  const colors = ['#C49962', '#A87444', '#D7B27A', '#8E6238', '#B78652', '#9A6A3C'];
  ctx.fillStyle = '#5A3E2A';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  for (let index = 0; index < count; index += 1) {
    ctx.fillStyle = colors[index % colors.length];
    ctx.fillRect(0, index * plank + gap, TEXTURE_SIZE, plank - gap * 2);
    const seam = ((index % 2) * 0.5 + 0.18) * TEXTURE_SIZE;
    ctx.fillStyle = '#5A3E2A';
    ctx.fillRect(seam, index * plank, gap * 1.6, plank);
    ctx.fillStyle = 'rgba(90, 48, 18, 0.18)';
    ctx.fillRect(0, index * plank + plank * 0.42, TEXTURE_SIZE, 2);
  }
}

function paintConcrete(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#C9C6BF';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(5);
  for (let index = 0; index < 700; index += 1) {
    ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(80,78,72,0.08)';
    ctx.fillRect(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, 2 + random() * 3, 2 + random() * 3);
  }
  ctx.strokeStyle = '#A7A39A';
  ctx.lineWidth = TEXTURE_SIZE * 0.012;
  ctx.beginPath();
  ctx.moveTo(0, TEXTURE_SIZE / 2);
  ctx.lineTo(TEXTURE_SIZE, TEXTURE_SIZE / 2);
  ctx.moveTo(TEXTURE_SIZE / 2, 0);
  ctx.lineTo(TEXTURE_SIZE / 2, TEXTURE_SIZE);
  ctx.stroke();
}

function paintGravel(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#8F877C';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(11);
  const colors = ['#6E675C', '#B2A898', '#7E766A', '#C6BBA8', '#5E574E', '#A3988A'];
  for (let index = 0; index < 980; index += 1) {
    ctx.fillStyle = colors[Math.floor(random() * colors.length)];
    ctx.beginPath();
    ctx.arc(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, 1.6 + random() * 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintSand(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#E4C98A';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(13);
  const colors = ['#F3E2B0', '#D7B56A', '#C9A15A', '#EED7A0', '#B9924C'];
  for (let index = 0; index < 900; index += 1) {
    ctx.fillStyle = colors[Math.floor(random() * colors.length)];
    ctx.beginPath();
    ctx.arc(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, 1.2 + random() * 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintWater(ctx: ICanvasRenderingContext): void {
  ctx.fillStyle = '#3C8FBF';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const random = mulberry32(17);
  for (let index = 0; index < 28; index += 1) {
    ctx.strokeStyle = random() > 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(18,70,96,0.28)';
    ctx.lineWidth = 2 + random() * 4;
    ctx.beginPath();
    const y = random() * TEXTURE_SIZE;
    ctx.moveTo(0, y);
    ctx.lineTo(TEXTURE_SIZE * 0.25, y - 10);
    ctx.lineTo(TEXTURE_SIZE * 0.5, y + 8);
    ctx.lineTo(TEXTURE_SIZE * 0.75, y - 6);
    ctx.lineTo(TEXTURE_SIZE, y);
    ctx.stroke();
  }
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
