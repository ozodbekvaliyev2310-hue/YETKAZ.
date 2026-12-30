'use client';

import { tf, tj } from '@/lib/i18n';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';
import { saveRoad, soundRoads, stopTune, tryRoad, type Road } from '@/lib/sound';
import { useInstall } from './Install';
import { Modal, ModalHead } from './ui';

/**
 * Ovoz tekshiruvi (063): qo'ng'iroq to'liq chalinadi, odam "eshityapman" yoki "jim" deydi.
 * Jim bo'lsa keyingi yo'l bilan chalinadi, eshitilgani shu telefonda eslab qolinadi. Natija bazaga yoziladi: qaysi telefonda nima bo'lgani ko'rinadi.
 */
export function useSoundTest(tune: 'order' | 'ready') {
  const { sound, setSound, toast } = useApp();
  const kind = useInstall();
  const [step, setStep] = useState(-1); // -1 yopiq, 0..2 usul, 3 hammasi jim
  const roads = useRef<Road[]>([]);
  const last = useRef({ ok: false, why: '' });

  const log = (heard: boolean, i: number) => {
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    supabase.rpc('log_sound', { p_played: last.current.ok, p_heard: heard, p_why: [roads.current[i], last.current.why, kind, s ? 'seans:' + s.type : 'seans yo‘q'].join(' | '), p_device: navigator.userAgent.slice(0, 200) }).then(() => undefined);
  };
  const play = (i: number) => { // tugma bosilgan zahoti chaqiriladi: telefon faqat shunda ovozga ruxsat beradi
    setStep(i); last.current = { ok: false, why: 'kutilmoqda' };
    tryRoad(tune, roads.current[i]).then((r) => { last.current = r; });
  };
  const check = () => { if (!sound) setSound(true); roads.current = soundRoads(); play(0); };
  const close = () => { stopTune(); setStep(-1); };
  const yes = () => { log(true, step); saveRoad(roads.current[step]); close(); toast('Ovoz tayyor. Zakaz kelganda telefon shunday jiringlaydi'); };
  const no = () => { log(false, step); stopTune(); if (step < 2) play(step + 1); else setStep(3); };

  const box = step >= 0 && typeof document !== 'undefined' ? createPortal(
    <Modal open onClose={close}>
      <div className="col g-3">
        <ModalHead title={step < 3 ? 'Ovoz chalinyapti' : 'Telefon jim turibdi'} sub={step < 3 ? tf('{0}-usul, hammasi 3 ta', step + 1) : 'Quyidagilarni birma-bir tekshiring'} onClose={close} />
        {step < 3 ? <>
          <p className="snd-q">{tj('Hozir telefon yonidagi {0} tugmasini bosib turing. Eshityapsizmi?', <strong>+ (ovoz)</strong>)}</p>
          <button type="button" className="btn btn-primary snd-b" onClick={yes}>Ha, eshityapman</button>
          <button type="button" className="btn btn-outline snd-b" onClick={no}>{step < 2 ? 'Yo‘q, jim. Boshqa usulda chal' : 'Yo‘q, bu ham jim'}</button>
        </> : <>
          <ol className="ios-steps">
            {kind === 'ios-inapp' && <li>{tj('Siz saytni boshqa ilova ichida ochgansiz. {0} da oching: yetkazgo.com', <strong>Safari</strong>)}</li>}
            <li>Ovoz quloqchin yoki bluetooth kolonkaga ketayotgan bo‘lishi mumkin. Bluetoothni o‘chirib ko‘ring.</li>
            <li>YouTube’da video qo‘ying. U ham jim bo‘lsa, muammo telefonda.</li>
            <li>Telefonni o‘chirib yoqing va shu tugmani yana bosing.</li>
          </ol>
          <div className="notice">Bu natija YETKAZGO’ga yuborildi: telefon turini ko‘rib, tuzatamiz.</div>
          <button type="button" className="btn btn-primary snd-b" onClick={() => play(0)}>Qayta tekshirish</button>
        </>}
      </div>
    </Modal>, document.body) : null;
  return { check, box };
}
