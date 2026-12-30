import type { Metadata } from 'next';
import { Body } from './Body';

export const metadata: Metadata = { title: 'Yordam va aloqa — YETKAZGO', description: 'Buyurtma berish, to‘lov, bekor qilish va do‘kon ulash bo‘yicha savollarga javoblar. YETKAZGO bilan aloqa.' };

export default function HelpPage() { return <Body />; }
