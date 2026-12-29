import type { Metadata } from 'next';
import { Body } from './Body';

export const metadata: Metadata = { title: 'Yordam va aloqa — YETKAZ', description: 'Buyurtma berish, to‘lov, bekor qilish va do‘kon ulash bo‘yicha savollarga javoblar. YETKAZ bilan aloqa.' };

export default function HelpPage() { return <Body />; }
