import { MARK_WHITE, MARK_YELLOW, WORD } from '@/lib/brand';

/** Belgi: yashil kvadratda sariq va oq kapsuladan Y */
export const BrandMark = () => <svg viewBox="108 108 864 864" aria-hidden="true"><path fill="#FFC62E" d={MARK_YELLOW} /><path fill="#fff" d={MARK_WHITE} /></svg>;
/** “yetkazgo” yozuvi */
export const BrandWord = ({ h }: { h: number }) => <svg className="brand-word" role="img" aria-label="yetkazgo" width={Math.round((h * WORD.w) / WORD.h)} height={h} viewBox={`0 0 ${WORD.w} ${WORD.h}`}><path fillRule="evenodd" className="bw-a" d={WORD.dark} /><path fillRule="evenodd" className="bw-b" d={WORD.green} /></svg>;
