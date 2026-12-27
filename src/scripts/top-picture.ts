/**
 * The Top 10 as one picture (PNG, 1600×1000), to share where a link would only show a line of text.
 * Loaded when someone asks for it. It is drawn from the same data and the same colors as the page,
 * always in the dark theme, so it looks the same whoever makes it.
 */
import { PERFECT_LABEL, PERFECT_SCORE, tierFor, TOP_TIER_ID } from '../config/rating';
import { SITE } from '../config/site';
import type { ViewItem } from '../lib/model';
import { largeCover } from '../lib/render';

const W = 1600;
const H = 1000;
const PAD = 72;
const FLOOR = H - PAD;
const TEXT = '"Inter Variable", system-ui, sans-serif';
const DISPLAY = `"Outfit Variable", ${TEXT}`;
/** Height of a cover for its width, as everywhere on the page. */
const COVER = 318 / 225;

/** Places 1, 2 and 3: where they stand and how large they are. */
const PODIUM = [
  { center: 546, cover: 300, step: 150, title: 30, number: 84 },
  { center: 222, cover: 236, step: 100, title: 25, number: 58 },
  { center: 870, cover: 206, step: 66, title: 25, number: 44 },
];
const COLUMN = 300;
/** Places 4 to 10, in a list on the right. */
const LIST = { x: 1096, top: 176, thumb: 64 };

/**
 * A picture that may be drawn and then saved; null when it cannot be had. The browser only allows
 * it when the server agrees in its answer. The covers already on the page were asked for without
 * that question, and the browser would give those answers again, so this uses an address of its own.
 */
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((done) => {
    const img = new Image();
    const timer = setTimeout(() => done(null), 12_000);
    img.crossOrigin = 'anonymous'; // without this the browser would refuse to save the drawing
    img.onload = () => (clearTimeout(timer), done(img));
    img.onerror = () => (clearTimeout(timer), done(null));
    img.src = `${src}?picture`;
  });
}

async function loadCover(item: ViewItem, large: boolean): Promise<HTMLImageElement | null> {
  if (!item.image) return null;
  return (large ? await loadImage(largeCover(item.image)) : null) ?? loadImage(item.image);
}

/** Resolves a CSS color of the page (its variables included) as the dark theme shows it. */
function darkColors(): { color: (css: string) => string; done: () => void } {
  const probe = document.createElement('span');
  probe.style.colorScheme = 'dark';
  probe.hidden = true;
  document.body.append(probe);
  return {
    color(css) {
      probe.style.color = css;
      return getComputedStyle(probe).color;
    },
    done: () => probe.remove(),
  };
}

/** The text in at most `max` lines that fit; what does not fit is cut with an ellipsis. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const fits = (s: string) => ctx.measureText(s).width <= width;
  const cut = (s: string) => {
    if (fits(s)) return s;
    let end = s.length;
    while (end > 1 && !fits(`${s.slice(0, end).trimEnd()}…`)) end--;
    return `${s.slice(0, end).trimEnd()}…`;
  };
  const words = text.split(/\s+/);
  const out: string[] = [];
  while (words.length > 0 && out.length < max - 1) {
    let line = words.shift()!;
    while (words.length > 0 && fits(`${line} ${words[0]}`)) line += ` ${words.shift()}`;
    out.push(cut(line));
  }
  if (words.length > 0) out.push(cut(words.join(' ')));
  return out;
}

/** The same lines, broken so that they come out about equally long and no word is left alone. */
function evenLines(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  let best = lines(ctx, text, width, max);
  const count = best.length;
  const whole = (l: string[]) => l.length === count && l.join(' ') === text;
  for (let w = width - 8; count > 1 && w > width / 2; w -= 8) {
    const next = lines(ctx, text, w, max);
    if (!whole(next)) break;
    best = next;
  }
  return best;
}

/** `heading` says which ten these are, after my name. */
export async function topPicture(items: ViewItem[], heading: string, english: boolean): Promise<Blob> {
  const titleOf = (i: ViewItem) => (english && i.titleEn ? i.titleEn : i.title);
  const all = items.map(titleOf).join('');
  const [covers] = await Promise.all([
    Promise.all(items.map((item, i) => loadCover(item, i < 3))),
    ...[`600 54px ${DISPLAY}`, `650 30px ${TEXT}`, `550 22px ${TEXT}`, `300 34px ${TEXT}`].map((font) => document.fonts.load(font, `${SITE.title}0–9${all}`)),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  const { color, done } = darkColors();
  const accent = color('var(--accent)');
  const text = color('var(--text)');
  const text2 = color('var(--text-2)');
  const text3 = color('var(--text-3)');

  const box = (x: number, y: number, w: number, h: number, r: number | number[]) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  const write = (s: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font;
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
  };
  const across = (x: number, y: number, w: number, h: number, stops: string[]) => {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    stops.forEach((stop, i) => g.addColorStop(i / (stops.length - 1), stop));
    return g;
  };

  /** The cover with rounded corners, the glow or frame of its score and the gold bookmark of a mention. */
  const drawCover = (item: ViewItem, img: HTMLImageElement | null, x: number, y: number, w: number) => {
    const h = w * COVER;
    const r = Math.max(6, w * 0.035);
    const top = item.tierId === TOP_TIER_ID;
    const tint = item.coverColor && /^#[0-9a-f]{6}$/.test(item.coverColor) ? item.coverColor : color('var(--surface-2)');
    ctx.save();
    ctx.shadowColor = top ? color('color-mix(in oklch, var(--tier-sp-solid) 75%, transparent)') : 'rgb(0 0 0 / 0.5)';
    ctx.shadowBlur = top ? w * 0.13 : w * 0.08;
    ctx.fillStyle = tint;
    box(x, y, w, h, r);
    ctx.fill();
    ctx.restore();
    ctx.save();
    box(x, y, w, h, r);
    ctx.clip();
    if (img) {
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const [iw, ih] = [img.naturalWidth * scale, img.naturalHeight * scale];
      ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
    } else {
      ctx.textBaseline = 'middle';
      write(titleOf(item).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase(), x + w / 2, y + h / 2, `600 ${w * 0.4}px ${DISPLAY}`, text, 'center');
    }
    if (item.highlight) {
      const [rw, rx] = [w * 0.13, x + w * 0.76];
      const rh = rw * 1.6;
      ctx.fillStyle = across(0, y, 0, rh, [color('color-mix(in oklch, var(--hl-solid) 82%, black)'), color('var(--hl-solid)')]);
      ctx.beginPath();
      for (const [px, py] of [[0, 0], [rw, 0], [rw, rh], [rw / 2, rh * 0.76], [0, rh]] as const) ctx.lineTo(rx + px, y + py);
      ctx.fill();
    }
    ctx.restore();
    if (item.final === PERFECT_SCORE) {
      ctx.lineWidth = Math.max(2, w * 0.014);
      ctx.strokeStyle = across(x, y, w, h, [color('var(--tier-s-solid)'), color('var(--perfect-comet)'), color('var(--tier-sp-solid)'), color('var(--tier-s-solid)')]);
      box(x, y, w, h, r);
      ctx.stroke();
    }
  };

  /** The badge of a score, `h` high, from `x` (or around it). Returns nothing for a title without one. */
  const drawBadge = (item: ViewItem, x: number, y: number, h: number, { label = false, centered = false } = {}) => {
    const tier = tierFor(item.final);
    if (!tier || item.final === null) return;
    const perfect = item.final === PERFECT_SCORE;
    const size = h * 0.48;
    const bold = `700 ${size}px ${TEXT}`;
    const plain = `550 ${size}px ${TEXT}`;
    const words = `${item.final}${label ? `  ${perfect ? PERFECT_LABEL : tier.label}` : ''}`;
    const inset = h * 0.12;
    ctx.font = bold;
    const nameW = Math.max(h * 1.1, ctx.measureText(tier.name).width + h * 0.4);
    ctx.font = plain;
    const width = inset + nameW + h * 0.3 + ctx.measureText(words).width + h * 0.38;
    const left = centered ? x - width / 2 : x;
    const bg = color(`var(--tier-${tier.id}-bg)`);
    const fg = color(`var(--tier-${tier.id}-fg)`);
    ctx.fillStyle = perfect ? across(left, 0, width, 0, [color('var(--tier-s-fg)'), fg]) : bg;
    box(left, y, width, h, h * 0.28);
    ctx.fill();
    ctx.fillStyle = perfect ? bg : fg;
    box(left + inset, y + inset, nameW, h - 2 * inset, h * 0.18);
    ctx.fill();
    ctx.textBaseline = 'middle';
    write(tier.name, left + inset + nameW / 2, y + h * 0.53, bold, perfect ? fg : bg, 'center');
    write(words, left + inset + nameW + h * 0.3, y + h * 0.53, plain, perfect ? bg : fg);
  };

  // Background and heading
  ctx.fillStyle = color('var(--bg)');
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(PODIUM[0]!.center, 420, 0, PODIUM[0]!.center, 420, 760);
  glow.addColorStop(0, color('color-mix(in oklch, var(--accent) 15%, transparent)'));
  glow.addColorStop(1, color('color-mix(in oklch, var(--accent) 0%, transparent)'));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent;
  box(PAD, 68, 6, 46, 3);
  ctx.fill();
  write(`${SITE.nickname}’s ${heading}`, PAD + 26, 108, `600 54px ${DISPLAY}`, text);
  write(new URL(SITE.url).host, W - PAD, 92, `600 26px ${TEXT}`, accent, 'right');
  write(new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), W - PAD, 124, `400 20px ${TEXT}`, text3, 'right');

  // Podium: the step first, then the badge, the title and the cover upwards from it.
  items.slice(0, 3).forEach((item, i) => {
    const p = PODIUM[i]!;
    const left = p.center - COLUMN / 2;
    const stepTop = FLOOR - p.step;
    const tint = item.coverColor && /^#[0-9a-f]{6}$/.test(item.coverColor) ? item.coverColor : 'var(--accent)';
    ctx.fillStyle = across(0, stepTop, 0, p.step, [color(`color-mix(in oklch, ${tint} ${i === 0 ? 38 : 24}%, var(--surface-2))`), color('var(--surface-2)')]);
    ctx.save();
    box(left, stepTop, COLUMN, p.step, [14, 14, 0, 0]);
    ctx.clip();
    ctx.fillRect(left, stepTop, COLUMN, p.step);
    ctx.fillStyle = color(`color-mix(in oklch, ${tint} ${i === 0 ? 85 : 65}%, transparent)`);
    ctx.fillRect(left, stepTop, COLUMN, 4);
    ctx.restore();
    ctx.textBaseline = 'middle';
    write(String(i + 1), p.center, stepTop + p.step / 2 + 4, `700 ${p.number}px ${TEXT}`, i === 0 ? accent : text, 'center');

    const badge = i === 0 ? 40 : 34;
    drawBadge(item, p.center, stepTop - 20 - badge, badge, { label: true, centered: true });
    ctx.font = `650 ${p.title}px ${TEXT}`;
    const title = evenLines(ctx, titleOf(item), COLUMN - 8, 3);
    const lineHeight = p.title * 1.25;
    let y = stepTop - 20 - badge - 14 - title.length * lineHeight;
    const coverTop = y - 18 - p.cover * COVER;
    ctx.textBaseline = 'middle';
    for (const line of title) {
      write(line, p.center, y + lineHeight / 2, `650 ${p.title}px ${TEXT}`, text, 'center');
      y += lineHeight;
    }
    drawCover(item, covers[i] ?? null, p.center - p.cover / 2, coverTop, p.cover);
  });

  // Places 4 to 10
  const rest = items.slice(3, 10);
  const row = (FLOOR - LIST.top) / 7;
  rest.forEach((item, i) => {
    const y = LIST.top + i * row;
    const middle = y + row / 2;
    if (i > 0) {
      ctx.fillStyle = color('var(--border)');
      ctx.fillRect(LIST.x, y, W - PAD - LIST.x, 1);
    }
    ctx.textBaseline = 'middle';
    write(String(i + 4), LIST.x + 40, middle, `300 34px ${TEXT}`, text2, 'right');
    const thumbH = LIST.thumb * COVER;
    drawCover(item, covers[i + 3] ?? null, LIST.x + 62, middle - thumbH / 2, LIST.thumb);
    const x = LIST.x + 62 + LIST.thumb + 20;
    ctx.font = `550 21px ${TEXT}`;
    const title = evenLines(ctx, titleOf(item), W - PAD - x, 2);
    const height = title.length * 26 + 8 + 28;
    let ty = middle - height / 2;
    ctx.textBaseline = 'middle';
    for (const line of title) {
      write(line, x, ty + 13, `550 21px ${TEXT}`, text);
      ty += 26;
    }
    drawBadge(item, x, ty + 8, 28);
  });
  done();

  return new Promise((ok, fail) => canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('no picture'))), 'image/png'));
}
