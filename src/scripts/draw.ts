/**
 * "Draw an anime": a card from my best titles (A+ and up), drawn like in a gacha game. A face-down
 * card is dealt on a dark stage, a streak of light in the color of the tier falls on it, and it
 * turns round to the cover. A click turns it over to my score, the favorite character and the best
 * episode. Fetched, with its stylesheet, when the button is first pointed at or pressed.
 */
import { esc, largeCover, scoreChip } from '../lib/render';
import type { ViewItem } from '../lib/model';
import { tierById } from '../config/rating';
import css from '../styles/draw.css?inline';
import { holo } from './holo';
import { reducedMotion } from './motion';

const SIGN =
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M11.5 22a4.5 4.5 0 0 1 9 0z" fill="currentColor" stroke="none"/><path d="M7.5 22a8.5 8.5 0 0 1 17 0"/><path d="M3.5 22a12.5 12.5 0 0 1 25 0M3.5 26h25" opacity=".55"/></svg>';

let dialog: HTMLDialogElement | null = null;
let el: Record<'light' | 'streak' | 'ring' | 'place' | 'card' | 'turn' | 'back' | 'cover' | 'title' | 'say', HTMLElement>;
/** The titles left in the bag: each comes once before any comes again. */
let bag: ViewItem[] = [];
let pool: ViewItem[] = [];
let now: ViewItem | null = null;
let openDetails: (item: ViewItem) => void = () => {};
/** Counts the draws, so that one that was cut short knows it. */
let draw = 0;
let running: Animation[] = [];
/** Half turns the card has made: odd shows the cover, even the side under it. */
let turns = 0;

const nameOf = (item: ViewItem): string => (document.documentElement.dataset.titles === 'en' && item.titleEn ? item.titleEn : item.title);

function build(): HTMLDialogElement {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const d = document.createElement('dialog');
  d.className = 'draw';
  d.setAttribute('aria-label', 'Draw an anime');
  d.innerHTML =
    `<div class="draw__stage" data-el="stage"><div class="draw__light" data-el="light"></div><div class="draw__streak" data-el="streak"></div>` +
    `<div class="draw__place" data-el="place"><button class="draw__card" type="button" data-el="card"><span class="vh">Turn the card over. </span>` +
    `<span class="draw__turn" data-el="turn"><span class="draw__face draw__face--back" data-el="back"></span><span class="draw__face draw__face--cover" data-el="cover"></span></span></button>` +
    `<span class="draw__ring" data-el="ring"></span></div>` +
    `<div class="draw__under"><p class="draw__title" data-el="title"></p>` +
    `<p class="draw__buttons"><button class="draw__btn draw__btn--main" type="button" data-do="again">Draw again</button><button class="draw__btn" type="button" data-do="details">Details</button></p></div></div>` +
    `<button class="icon-btn draw__close" type="button" data-do="close" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
    `<p class="vh" role="status" data-el="say"></p>`;
  el = Object.fromEntries([...d.querySelectorAll<HTMLElement>('[data-el]')].map((e) => [e.dataset.el, e])) as typeof el;
  d.addEventListener('click', (e) => {
    const target = e.target as Element;
    const what = target.closest<HTMLElement>('[data-do]')?.dataset.do;
    if (what === 'close') return d.close();
    // While the card is still being dealt, a click anywhere jumps to the end.
    if (d.dataset.open === undefined) return running.forEach((a) => a.finish());
    if (what === 'again') return void deal();
    if (what === 'details' && now) {
      const item = now;
      d.close();
      return openDetails(item);
    }
    if (target.closest('.draw__card')) return turnOver();
    if (!target.closest('.draw__under')) d.close();
  });
  d.addEventListener('close', () => {
    draw++;
    running.forEach((a) => a.cancel());
  });
  // The foil of an S+ card, for a mouse.
  el.card.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse' && now?.tierId === 'sp' && d.dataset.open !== undefined && !reducedMotion.matches) holo(el.card, el.card, el.cover);
  });
  document.body.append(d);
  return d;
}

function turnOver(): void {
  turns++;
  el.turn.animate({ transform: [`rotateY(${(turns - 1) * 180}deg)`, `rotateY(${turns * 180}deg)`] }, { duration: reducedMotion.matches ? 0 : 620, easing: 'cubic-bezier(0.3, 0.8, 0.3, 1)' });
  el.turn.style.transform = `rotateY(${turns * 180}deg)`;
}

function info(item: ViewItem): string {
  const tier = tierById(item.tierId!)!;
  const pick = (picture: string, label: string, name: string, score: number | null): string =>
    `<span class="draw__pick">${picture}<span>${label}</span><span>${esc(name)}</span>${scoreChip(score)}</span>`;
  return (
    `<span class="draw__info"><span class="draw__score"><strong>${item.final}</strong><span>${esc(tier.name)} · ${item.final === 100 ? 'Perfect' : esc(tier.label)}</span></span>` +
    `<span class="draw__meta">${[item.type, item.year, item.studio].filter(Boolean).map((v) => esc(String(v))).join(' · ')}<br>${esc(item.genres.slice(0, 4).join(', '))}</span><span class="draw__picks">` +
    (item.favoriteCharacter
      ? pick(
          item.favoriteCharacterImage ? `<img src="${esc(item.favoriteCharacterImage)}" alt="">` : `<span class="draw__ep">${esc(item.favoriteCharacter.slice(0, 1))}</span>`,
          'Favorite character',
          item.favoriteCharacter,
          item.favoriteCharacterScore,
        )
      : '') +
    (item.bestEpisode ? pick(`<span class="draw__ep">${item.bestEpisode}</span>`, 'Best episode', item.bestEpisodeTitle || `Episode ${item.bestEpisode}`, item.bestEpisodeScore) : '') +
    `</span></span>`
  );
}

/** The cover in the large size, decoded; the size the page uses when there is no large one. */
async function picture(item: ViewItem): Promise<HTMLImageElement> {
  const img = new Image(460, 650);
  img.alt = '';
  img.src = largeCover(item.image!);
  try {
    await img.decode();
  } catch {
    img.src = item.image!;
    await img.decode().catch(() => undefined);
  }
  return img;
}
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));

/**
 * The first time a browser shows the rays, the foil and a turning card, the graphics card prepares
 * for each of them and holds everything up for a tenth of a second. So each of them moves once, all
 * but invisible, on a twin of the card, while the real one lies still and nobody can see a pause.
 */
let warm = false;
async function warmUp(): Promise<void> {
  warm = true;
  const twin = el.place.cloneNode(true) as HTMLElement;
  twin.inert = true;
  twin.style.cssText = 'grid-area: 2 / 1; opacity: 0.004';
  const part = (name: string) => twin.querySelector<HTMLElement>(`[data-el=${name}]`)!;
  const foil = document.createElement('span');
  foil.className = 'foil';
  const cover = new Image(460, 650);
  cover.src = '/avatar.webp';
  part('cover').replaceChildren(cover, foil);
  el.place.after(twin);
  const all = [
    part('turn').animate({ transform: ['rotateY(0deg)', 'rotateY(180deg)'] }, 200),
    twin.animate({ transform: ['none', 'scale(1.09)'] }, 200),
    part('ring').animate({ opacity: [0.9, 0.5], transform: ['scale(1)', 'scale(1.4)'] }, 200),
    el.light.animate({ opacity: [0.002, 0.004] }, 200),
    el.streak.animate({ opacity: [0.002, 0.004], transform: ['scaleX(0.3)', 'scaleX(1.5)'] }, 200),
    foil.animate({ '--foil-x': ['0%', '100%'], opacity: [0.5, 1] }, 200),
  ];
  for (let i = 0; i < 4; i++) await frame();
  // From here on, however long that took: the side with the picture, and then the card at rest.
  all.forEach((a) => (a.currentTime = 120));
  for (let i = 0; i < 4; i++) await frame();
  all[0]!.cancel();
  part('turn').style.transform = 'rotateY(180deg)';
  all.forEach((a, i) => i > 0 && (a.currentTime = 150));
  for (let i = 0; i < 4; i++) await frame();
  all.forEach((a) => a.cancel());
  twin.remove();
}

async function deal(): Promise<void> {
  const mine = ++draw;
  const again = now !== null && dialog!.dataset.open !== undefined;
  if (bag.length === 0) bag = [...pool];
  let i = Math.floor(Math.random() * bag.length);
  if (bag[i] === now && bag.length > 1) i = (i + 1) % bag.length;
  const item = bag.splice(i, 1)[0]!;
  now = item;
  const loading = picture(item);
  const still = reducedMotion.matches;
  const top = item.tierId === 'sp';
  /** Run animations side by side; resolves to false when this draw was cut off by another one. */
  const play = async (...list: Animation[]): Promise<boolean> => {
    running = list;
    await Promise.allSettled(list.map((a) => a.finished));
    return mine === draw;
  };
  const out = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

  delete dialog!.dataset.open;
  if (again && !still) {
    const gone = await play(
      el.place.animate({ transform: ['none', 'translateX(-70vw) rotate(-14deg)'], opacity: [1, 0] }, { duration: 260, easing: 'ease-in', fill: 'forwards' }),
      el.light.animate({ opacity: [getComputedStyle(el.light).opacity, '0'] }, { duration: 260, fill: 'forwards' }),
    );
    if (!gone) return;
  }
  el.place.getAnimations().forEach((a) => a.cancel());
  el.light.getAnimations().forEach((a) => a.cancel());
  el.light.style.opacity = '0';
  delete dialog!.dataset.tier;
  el.back.innerHTML = `<span class="draw__sign">${SIGN}</span>`;
  el.cover.replaceChildren();
  turns = 0;
  el.turn.style.transform = 'none';
  el.title.textContent = el.say.textContent = '';

  if (!still) {
    const dealt = await play(
      el.place.animate({ transform: ['translateY(70vh) rotate(9deg) scale(0.8)', 'none'], opacity: [0, 1] }, { duration: 520, easing: out }),
    );
    if (!dealt) return;
    if (!warm) await warmUp();
  }
  const img = await Promise.race([loading, wait(4000).then(() => null)]);
  if (mine !== draw) return;
  el.cover.append(img ?? new Image());
  if (!img) void loading.then((late) => mine === draw && el.cover.replaceChildren(late));

  dialog!.dataset.tier = item.tierId!;
  if (!still) {
    // The light falls, the card shakes, longer for an S+.
    const shake = top ? 900 : 560;
    const lit = await play(
      el.streak.animate(
        [
          { opacity: 0, transform: 'translateY(-100%) scaleX(0.25)' },
          { opacity: 1, transform: 'translateY(0) scaleX(0.3)', offset: 0.35 },
          { opacity: 1, transform: 'translateY(0) scaleX(0.55)', offset: 0.75 },
          { opacity: 0, transform: 'translateY(0) scaleX(1.5)' },
        ],
        { duration: shake + 180, easing: 'ease-in-out' },
      ),
      el.light.animate({ opacity: [0, 0.35, 1] }, { duration: shake, easing: 'ease-in', fill: 'forwards' }),
      el.place.animate(
        Array.from({ length: 9 }, (_, n) => ({ transform: n % 8 === 0 ? 'none' : `translate(${(n % 2 ? 1 : -1) * n * 0.55}px, ${n % 3 ? -1 : 1}px) rotate(${(n % 2 ? 1 : -1) * n * 0.16}deg)` })),
        { duration: shake, easing: 'linear' },
      ),
    );
    if (!lit) return;
  }
  el.light.getAnimations().forEach((a) => a.cancel());
  el.light.style.opacity = '1';
  turns = 1;
  el.turn.style.transform = 'rotateY(180deg)';
  if (!still) {
    const open = await play(
      el.turn.animate({ transform: ['rotateY(0deg)', 'rotateY(180deg)'] }, { duration: 760, easing: 'cubic-bezier(0.35, 0.7, 0.25, 1)' }),
      el.place.animate({ transform: ['none', 'scale(1.09)', 'none'] }, { duration: 760, easing: 'ease-in-out' }),
      el.ring.animate({ opacity: [0.9, 0], transform: ['scale(1)', `scale(${top ? 1.75 : 1.4})`] }, { duration: 760, easing: 'ease-out' }),
    );
    if (!open) return;
  }
  el.back.innerHTML = info(item);
  const tier = tierById(item.tierId!)!;
  el.title.textContent = nameOf(item);
  el.say.textContent =
    `${nameOf(item)}. My score ${item.final}, ${tier.name} ${tier.label}.` +
    (item.favoriteCharacter ? ` Favorite character ${item.favoriteCharacter}.` : '') +
    (item.bestEpisode ? ` Best episode ${item.bestEpisode}.` : '');
  dialog!.dataset.open = '';
  if (top && !still) {
    // One sweep of light over the foil, which a phone sees as well.
    const sweep = document.createElement('span');
    sweep.className = 'foil foil--sweep';
    el.cover.append(sweep);
    void sweep.animate({ '--foil-x': ['-20%', '120%'], '--foil-y': ['0%', '100%'], opacity: [0, 1, 1, 0] }, { duration: 1300, easing: 'ease-in-out' }).finished.finally(() => sweep.remove());
  }
}

export function openDraw(items: ViewItem[], details: (item: ViewItem) => void): void {
  dialog ??= build();
  openDetails = details;
  // New notes can change what is in the pool; the bag keeps what is left of it.
  pool = items;
  bag = bag.flatMap((b) => items.filter((i) => i.key === b.key));
  delete dialog.dataset.open;
  now = null;
  dialog.showModal();
  el.card.focus({ preventScroll: true });
  void deal();
}
