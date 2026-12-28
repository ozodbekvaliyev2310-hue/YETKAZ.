'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getLang } from '@/lib/i18n';
import { TIcon } from './Icons';
import { Modal, ModalHead } from './ui';

/** Video almashsa: fayl nomidagi raqam oshiriladi, uzunligi va bo'lim soniyalari shu yerda yangilanadi */
const VIDEO = '/qollanma/dokon-ochish-3.mp4', POSTER = '/qollanma/dokon-ochish-3.jpg', LENGTH = '3:49';
const PARTS: [number, string][] = [
  [12, 'Tarif tanlash'], [29.9, 'Ro‘yxatdan o‘tish'], [41.6, 'Do‘kon ma’lumotlari'], [63.1, 'Rasm yuklash'], [71.5, 'Yetkazish narxi'], [84.5, 'Panel parollari'],
  [93.9, 'Shartlar va Telegram'], [129.2, 'Taom qo‘shish'], [154.7, 'Zakaz qabul qilish'], [171.5, 'Kuryer ishi'], [184.6, 'QR kodlar'], [201.5, 'Admin panel va tushum'],
];
const clock = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/** Do'kon ochish video qo'llanmasi: ixtiyoriy, bosilmaguncha videodan hech narsa yuklanmaydi */
export function GuideVideo() {
  const [open, setOpen] = useState(false);
  const [bad, setBad] = useState(false);
  const v = useRef<HTMLVideoElement>(null);
  const jump = (s: number) => {
    const e = v.current;
    if (!e) return;
    const go = () => { e.currentTime = s; e.play().catch(() => undefined); };
    if (e.readyState > 0) go(); else { e.addEventListener('loadedmetadata', go, { once: true }); e.load(); }
    e.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  return (
    <>
      <button type="button" className="card gv-open" onClick={() => { setBad(false); setOpen(true); }}>
        <span className="gv-play"><TIcon name="player-play" size={24} sw={2.2} /></span>
        <span className="gv-t"><strong>Do‘kon qanday ochiladi?</strong><span>Video qo‘llanma: hamma qadam boshidan oxirigacha</span></span>
        <b className="tabular" data-raw="">{LENGTH}</b>
      </button>
      {open && createPortal(
        <Modal open onClose={() => setOpen(false)}>
          <div className="col g-3">
            <ModalHead title="Do‘kon qanday ochiladi?" sub={getLang() === 'uz' ? 'Kerakli bo‘limni bosib, o‘sha joydan ko‘rsangiz ham bo‘ladi' : 'Video o‘zbek tilida, lotin yozuvida'} onClose={() => setOpen(false)} />
            <video ref={v} className="gv-video" src={VIDEO} poster={POSTER} controls playsInline autoPlay preload="metadata" onError={() => setBad(true)} aria-label="Do‘kon ochish video qo‘llanmasi" />
            {bad && <div className="notice red" role="alert">Video ochilmadi. Internetni tekshirib, oynani qayta oching.</div>}
            <div className="gv-parts">
              {PARTS.map(([s, t]) => <button key={t} type="button" onClick={() => jump(s)}><b className="tabular" data-raw="">{clock(s)}</b><span>{t}</span></button>)}
            </div>
          </div>
        </Modal>, document.body)}
    </>
  );
}
