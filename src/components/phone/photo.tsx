'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Crop, Images } from 'lucide-react';
import { isFrame, preparePicture, type Corners } from '@/lib/picture';
import { cn } from '@/lib/utils';
import { Btn, button, Notice } from './ui';

const START: Corners = [{ x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 }, { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 }];
const NAMES = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'];
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Four corners to pull onto the painting. A magnifier shows the spot that the finger covers. */
function Straighten({ url, busy, problem, onDone, onCancel }: { url: string; busy: boolean; problem: string | null; onDone: (corners: Corners) => void; onCancel: () => void }) {
  const [corners, setCorners] = useState(START);
  const [held, setHeld] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const frame = useRef<HTMLDivElement>(null);
  const move = (index: number, x: number, y: number) => setCorners((now) => {
    const next = now.map((c, i) => (i === index ? { x: clamp(x), y: clamp(y) } : c)) as Corners;
    return isFrame(next) ? next : now;
  });
  const point = held === null ? null : corners[held];
  return (
    <div>
      <p className="mb-3 text-[16px] text-stone">Pull the four corners onto the corners of the painting.</p>
      <div className="flex justify-center">
        <div ref={frame} className="relative touch-none select-none">
          {/* eslint-disable-next-line @next/next/no-img-element -- a photo from this phone */}
          <img src={url} alt="Your photo" draggable={false} className="block max-h-[58vh] max-w-full" onLoad={(e) => setSize({ width: e.currentTarget.clientWidth, height: e.currentTarget.clientHeight })} />
          <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
            <path d={`M0 0H1V1H0ZM${corners.map((c) => `${c.x} ${c.y}`).join('L')}Z`} fillRule="evenodd" fill="#1C1B1A" fillOpacity=".5" />
            <path d={`M${corners.map((c) => `${c.x} ${c.y}`).join('L')}Z`} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {corners.map((c, i) => (
            <button
              key={NAMES[i]} type="button" aria-label={`${NAMES[i]}. Move it with the arrow keys.`}
              className="absolute -ml-7 -mt-7 grid h-14 w-14 touch-none place-items-center rounded-full"
              style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(i); }}
              onPointerMove={(e) => { if (held !== i) return; const box = frame.current!.getBoundingClientRect(); move(i, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height); }}
              onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)}
              onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); move(i, c.x + d[0] * 0.005, c.y + d[1] * 0.005); } }}
            ><span className="h-6 w-6 rounded-full border-[3px] border-white bg-magenta shadow" /></button>
          ))}
          {point && size.width > 0 && (
            <div aria-hidden className={cn('pointer-events-none absolute top-2 h-28 w-28 overflow-hidden rounded-full border-[3px] border-white shadow-lg', point.x < 0.5 ? 'right-2' : 'left-2')} style={{ backgroundImage: `url(${url})`, backgroundSize: `${size.width * 3}px ${size.height * 3}px`, backgroundPosition: `${53 - point.x * size.width * 3}px ${53 - point.y * size.height * 3}px`, backgroundRepeat: 'no-repeat', backgroundColor: '#1C1B1A' }}>
              <span className="absolute left-1/2 top-1/2 h-5 w-px -translate-y-1/2 bg-white" /><span className="absolute left-1/2 top-1/2 h-px w-5 -translate-x-1/2 bg-white" />
            </div>
          )}
        </div>
      </div>
      {problem && <div className="mt-4"><Notice tone="problem">{problem}</Notice></div>}
      <div className="mt-5 flex gap-3"><Btn look="main" disabled={busy} onClick={() => onDone(corners)}>{busy ? 'Straightening' : 'Straighten'}</Btn><Btn look="quiet" onClick={onCancel}>Cancel</Btn></div>
    </div>
  );
}

interface Urls { original: string; photo: string }
/** The browser keeps a photo in memory for as long as it has an address. */
const release = (urls: Urls | null) => { if (urls) { URL.revokeObjectURL(urls.original); URL.revokeObjectURL(urls.photo); } };

/** Takes or chooses a photo, straightens it if wanted, and hands over a picture that is ready to send. */
export function PhotoPicker({ onChange, onBusy, first = 'Take a photo' }: { onChange: (photo: Blob) => void; /** While a photo is prepared or straightened, the one handed over before is out of date and must not be saved. */ onBusy: (busy: boolean) => void; first?: string }) {
  const [original, setOriginal] = useState<Blob | null>(null);
  const [urls, setUrls] = useState<Urls | null>(null);
  const [straight, setStraight] = useState<'no' | 'now' | 'done'>('no');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Only the last photo somebody chose counts, however long each of them takes. */
  const turn = useRef(0);

  const current = useRef<Urls | null>(null);
  const show = (next: Urls) => { release(current.current); current.current = next; setUrls(next); };
  useEffect(() => () => { turn.current += 1; release(current.current); }, []);

  const unready = busy || straight === 'now';
  useEffect(() => { onBusy(unready); return () => onBusy(false); }, [unready, onBusy]);

  async function prepare(file: Blob, corners: Corners | null) {
    const mine = (turn.current += 1);
    setBusy(true);
    setProblem(null);
    try {
      const ready = await preparePicture(file, { corners });
      if (mine !== turn.current) return;
      setOriginal(file); show({ original: URL.createObjectURL(file), photo: URL.createObjectURL(ready) }); onChange(ready); setStraight(corners ? 'done' : 'no');
    } catch (error) { if (mine === turn.current) setProblem((error as Error).message); }
    if (mine === turn.current) setBusy(false);
  }
  const chosen = (e: React.ChangeEvent<HTMLInputElement>) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void prepare(file, null); };
  const inputs = (again: boolean) => (
    <>
      <label className={cn(button(again ? 'plain' : 'main'), 'cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink')}><Camera className="h-5 w-5" aria-hidden />{again ? 'Take another' : first}<input type="file" accept="image/*" capture="environment" onChange={chosen} className="sr-only" /></label>
      <label className={cn(button('plain'), 'cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink')}><Images className="h-5 w-5" aria-hidden />{again ? 'Choose another' : 'Choose a photo'}<input type="file" accept="image/*" onChange={chosen} className="sr-only" /></label>
    </>
  );

  if (straight === 'now' && urls) return <Straighten url={urls.original} busy={busy} problem={problem} onCancel={() => { turn.current += 1; setBusy(false); setProblem(null); setStraight('no'); }} onDone={(corners) => void prepare(original!, corners)} />;
  return (
    <div className="space-y-4">
      {problem && <Notice tone="problem">{problem}</Notice>}
      {/* eslint-disable-next-line @next/next/no-img-element -- a photo from this phone */}
      {urls && <img src={urls.photo} alt="Your photo" className="mx-auto max-h-[46vh] max-w-full" />}
      {busy && <p role="status" className="text-center text-[16px] text-stone">Getting your photo ready</p>}
      {urls ? (
        <div className="flex flex-wrap justify-center gap-3">
          {straight === 'done' ? <Btn onClick={() => void prepare(original!, null)} disabled={busy}>Undo straightening</Btn> : <Btn onClick={() => setStraight('now')} disabled={busy}><Crop className="h-5 w-5" aria-hidden />Straighten</Btn>}
          {inputs(true)}
        </div>
      ) : <div className="flex flex-col gap-3">{inputs(false)}</div>}
    </div>
  );
}
