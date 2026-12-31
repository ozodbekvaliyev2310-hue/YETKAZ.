'use client';

/** 078: panelning oxirgi ma'lum holati shu telefonda turadi: sahifa ochilganda bloklar keyin qo'shilib, ekranni surib yubormaydi. Haqiqiysi baribir bazadan olinadi */
const K = 'yetkaz_oxirgi_';
export const recall = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(K + k) || 'null') as T | null; } catch { return null; } };
export const keepIn = (k: string, v: unknown) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* xotira yopiq */ } };
