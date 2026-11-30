import { adminDb } from '../firebase/admin';
import { Professional } from '../types/professional';
import { WORKING_HOURS } from '../types/appointment';
import { timeToDecimal, decimalToTime, getDayOfWeek } from './time';

const MAX_SEARCH_DAYS = 90;
const MAX_PER_DAY = 3;   // horarios ofrecidos por día (repartidos en la jornada)
const MAX_RESULTS = 12;  // ≈ 4 días con lugar
const GAP_BETWEEN_TREATMENTS_MIN = 15; // margen entre tratamientos de distintos profesionales

export interface SlotCandidate {
    date: string;       // YYYY-MM-DD
    time: string;       // HH:mm
    endTime: string;    // HH:mm (calculado)
    professionalId: string;
    professionalName: string;
    durationMinutes: number;
}

export interface BookingOption {
    slots: SlotCandidate[];
    sameDay: boolean;
    gapMinutes: number; // 0 si son consecutivos
}

// ── helpers ──────────────────────────────────────────────────────────────────

const BUSINESS_TIME_ZONE = 'America/Argentina/Cordoba';

/**
 * Fecha de hoy (YYYY-MM-DD) en Argentina. El servidor corre en UTC: con
 * `new Date().toISOString()` entre las 21:00 y las 24:00 "hoy" ya era mañana,
 * y el agente ofrecía / descartaba días corridos en uno.
 */
export function todayInBusinessTz(): string {
    return new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIME_ZONE });
}

/** Suma días a una fecha YYYY-MM-DD sin depender de la zona horaria del servidor. */
export function addDaysToDateStr(dateStr: string, days: number): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().split('T')[0];
}

function addMinutesToTime(time: string, minutes: number): string {
    const decimal = timeToDecimal(time) + minutes / 60;
    return decimalToTime(decimal);
}

function minutesBetween(timeA: string, timeB: string): number {
    return Math.round((timeToDecimal(timeB) - timeToDecimal(timeA)) * 60);
}

/** Genera todos los slots de inicio posibles para un profesional en un día dado */
function getProfessionalWorkWindow(
    prof: Professional,
    date: string
): { start: string; end: string; lunchStart?: string; lunchEnd?: string } | null {
    const dayIndex = getDayOfWeek(date).toString();
    const schedule = prof.workingHours?.[dayIndex];
    if (!schedule?.enabled) return null;

    // Verificar excepciones (ausencias)
    const exceptions = prof.exceptions?.filter(ex => ex.date === date) || [];
    const hasFullDayAbsence = exceptions.some(ex => ex.type === 'absence' && !ex.start);
    if (hasFullDayAbsence) return null;

    return {
        start: schedule.start,
        end: schedule.end,
        lunchStart: schedule.lunchStart,
        lunchEnd: schedule.lunchEnd,
    };
}

type Block = { startDecimal: number; endDecimal: number };

/**
 * Caché de una búsqueda. Antes cada (profesional × día) hacía su propia consulta de turnos
 * y volvía a leer TODA la colección pendingBookings: una búsqueda repartida en varios días
 * tardaba de 20 s a más de 3 min. Con la caché se lee una vez por día y una vez en total.
 */
export interface SlotSearchCache {
    pendingSlots?: Promise<Array<{ professionalId: string; date: string; time: string; durationMinutes: number }>>;
    aptsByDate: Map<string, Promise<Array<{ professionalId: string; time: string; duration: number }>>>;
    times: Map<string, Promise<string[]>>;
}

export function createSlotSearchCache(): SlotSearchCache {
    return { aptsByDate: new Map(), times: new Map() };
}

function loadPendingSlots(cache: SlotSearchCache) {
    if (!cache.pendingSlots) {
        cache.pendingSlots = adminDb
            .collection('pendingBookings')
            .where('status', 'in', ['pending_payment', 'confirmed'])
            .get()
            .then(snap => {
                const now = new Date();
                const today = todayInBusinessTz();
                const out: Array<{ professionalId: string; date: string; time: string; durationMinutes: number }> = [];
                snap.docs.forEach(d => {
                    const data = d.data();
                    // Una reserva pending_payment vencida no debe seguir bloqueando el horario —
                    // el cliente abandonó el checkout de MercadoPago sin pagar.
                    if (data.status === 'pending_payment' && data.expiresAt?.toDate?.() < now) return;
                    for (const slot of (data.slots || []) as any[]) {
                        if (!slot?.date || slot.date < today) continue;
                        out.push({
                            professionalId: slot.professionalId,
                            date: slot.date,
                            time: slot.time,
                            durationMinutes: slot.durationMinutes || 60,
                        });
                    }
                });
                return out;
            });
    }
    return cache.pendingSlots;
}

function loadAppointmentsOfDay(cache: SlotSearchCache, date: string) {
    let p = cache.aptsByDate.get(date);
    if (!p) {
        p = adminDb
            .collection('appointments')
            .where('date', '==', date)
            .get()
            .then(snap => snap.docs
                .map(d => d.data())
                .filter(a => a.status !== 'cancelled')
                .map(a => ({ professionalId: a.professionalId, time: a.time, duration: a.duration || 1 })));
        cache.aptsByDate.set(date, p);
    }
    return p;
}

/** Obtiene turnos ocupados de un profesional en una fecha (appointments + pendingBookings) */
async function getOccupiedBlocks(
    professionalId: string,
    date: string,
    cache: SlotSearchCache
): Promise<Block[]> {
    const [apts, pending] = await Promise.all([loadAppointmentsOfDay(cache, date), loadPendingSlots(cache)]);
    const blocks: Block[] = [];
    for (const a of apts) {
        if (a.professionalId !== professionalId || !a.time) continue;
        const start = timeToDecimal(a.time);
        blocks.push({ startDecimal: start, endDecimal: start + a.duration });
    }
    // Reservas pendientes de pago / confirmadas (bloquean el slot hasta que expiren)
    for (const s of pending) {
        if (s.professionalId !== professionalId || s.date !== date || !s.time) continue;
        const start = timeToDecimal(s.time);
        blocks.push({ startDecimal: start, endDecimal: start + s.durationMinutes / 60 });
    }
    return blocks;
}

/** Devuelve los horarios de inicio disponibles para un profesional en un día dado */
function getAvailableStartTimes(
    prof: Professional,
    date: string,
    durationMinutes: number,
    cache: SlotSearchCache
): Promise<string[]> {
    const key = `${prof.id}|${date}|${durationMinutes}`;
    let p = cache.times.get(key);
    if (!p) {
        p = computeAvailableStartTimes(prof, date, durationMinutes, cache);
        cache.times.set(key, p);
    }
    return p;
}

async function computeAvailableStartTimes(
    prof: Professional,
    date: string,
    durationMinutes: number,
    cache: SlotSearchCache
): Promise<string[]> {
    const window = getProfessionalWorkWindow(prof, date);
    if (!window) return [];

    const durationDecimal = durationMinutes / 60;
    const occupied = await getOccupiedBlocks(prof.id, date, cache);

    const windowStart = timeToDecimal(window.start);
    const windowEnd = timeToDecimal(window.end);
    const lunchStart = window.lunchStart ? timeToDecimal(window.lunchStart) : null;
    const lunchEnd = window.lunchEnd ? timeToDecimal(window.lunchEnd) : null;

    const available: string[] = [];

    for (let t = windowStart; t + durationDecimal <= windowEnd; t += WORKING_HOURS.interval) {
        const end = t + durationDecimal;

        // No pasar por el almuerzo
        if (lunchStart && lunchEnd) {
            if (t < lunchEnd && end > lunchStart) continue;
        }

        // No solapar con turnos existentes
        const overlaps = occupied.some(b => t < b.endDecimal && end > b.startDecimal);
        if (overlaps) continue;

        available.push(decimalToTime(t));
    }

    return available;
}

// ── búsqueda principal ────────────────────────────────────────────────────────

export interface TreatmentGroup {
    treatmentId: string;
    treatmentName: string;
    zone: string;
    durationMinutes: number;
}

/**
 * Determina la lista de fechas candidatas para buscar disponibilidad.
 * Si algún grupo requiere un aparato, solo se consideran las fechas registradas
 * en `aparato_sessions` para ese tipo de aparato. En caso contrario, itera
 * los próximos MAX_SEARCH_DAYS días.
 */
async function buildCandidateDates(
    groups: TreatmentGroup[],
    todayStr: string,
    startAfterDate?: string
): Promise<string[]> {
    const aparatoDatesPerGroup = await Promise.all(
        groups.map(async (group) => {
            const treatSnap = await adminDb.collection('treatments').doc(group.treatmentId).get();
            if (!treatSnap.exists) return null;
            const requiereAparato: string | undefined = treatSnap.data()!.requiereAparato;
            if (!requiereAparato) return null;

            // Solo igualdad en la consulta y el filtro de fecha en memoria: combinar
            // treatment == X con date >= hoy exige un índice compuesto, y cuando ese índice
            // no estaba en Firestore la búsqueda fallaba y el agente no podía ofrecer
            // turnos de depilación láser (ni de ningún tratamiento con aparato).
            const sesSnap = await adminDb
                .collection('aparato_sessions')
                .where('treatment', '==', requiereAparato)
                .get();
            return [...new Set(
                sesSnap.docs
                    .map(d => d.data().date as string)
                    .filter(date => typeof date === 'string' && date >= todayStr)
            )].sort();
        })
    );

    const constrained = aparatoDatesPerGroup.filter((d): d is string[] => d !== null);

    if (constrained.length > 0) {
        // Intersección: solo fechas disponibles para TODOS los grupos con restricción
        let allowed = new Set(constrained[0]);
        for (let i = 1; i < constrained.length; i++) {
            allowed = new Set([...allowed].filter(d => constrained[i].includes(d)));
        }
        return [...allowed]
            .filter(d => d > todayStr && (!startAfterDate || d > startAfterDate))
            .sort();
    }

    // Sin restricción de aparato: generar los próximos MAX_SEARCH_DAYS días
    const dates: string[] = [];
    for (let offset = 1; offset <= MAX_SEARCH_DAYS; offset++) {
        const date = addDaysToDateStr(todayStr, offset);
        if (startAfterDate && date <= startAfterDate) continue;
        dates.push(date);
    }
    return dates;
}

/**
 * Busca las próximas opciones disponibles para uno o más tratamientos.
 * Si todos los tratamientos los puede hacer el mismo profesional, devuelve una sola franja.
 * Si requieren distintos profesionales, intenta encontrar combinaciones el mismo día (consecutivas o con poco gap).
 * Si algún tratamiento requiere un aparato (campo `requiereAparato` en Firestore), solo
 * considera las fechas registradas en `aparato_sessions` para ese tipo de aparato.
 */
export async function findAvailableBookingOptions(
    groups: TreatmentGroup[],
    preferMorning?: boolean, // true=mañana, false=tarde, undefined=cualquiera
    startAfterDate?: string, // YYYY-MM-DD — omite días en o antes de esta fecha
    onlyDate?: string        // YYYY-MM-DD — devuelve TODOS los horarios libres de ese día
): Promise<BookingOption[]> {
    const perDay = onlyDate ? 200 : MAX_PER_DAY;
    const maxResults = onlyDate ? 200 : MAX_RESULTS;
    // 1. Cargar profesionales activos
    const profsSnap = await adminDb
        .collection('professionals')
        .where('active', '==', true)
        .get();
    const professionals: Professional[] = profsSnap.docs.map(d => ({
        id: d.id,
        ...(d.data() as Omit<Professional, 'id'>),
        createdAt: d.data().createdAt?.toDate() || new Date(),
    }));

    // 2. Para cada grupo, filtrar qué profesionales pueden hacerlo
    const eligiblePerGroup: Professional[][] = groups.map(group => {
        const nameNorm = group.treatmentName.trim().toLowerCase();
        return professionals.filter(p => {
            if (!p.services?.length) return true;
            if (p.services.includes(group.treatmentId)) return true;
            // comparación tolerante: ignora espacios extra y mayúsculas
            return p.services.some(s => s.trim().toLowerCase() === nameNorm);
        });
    });

    // 3. Determinar fechas candidatas (respeta restricciones de aparato)
    const todayStr = todayInBusinessTz();
    const allDates = await buildCandidateDates(groups, todayStr, onlyDate ? undefined : startAfterDate);
    // Con onlyDate solo se mira ese día (si no es un día válido — pasado, sin máquina — queda vacío)
    const candidateDates = onlyDate ? allDates.filter(d => d === onlyDate) : allDates;

    const results: BookingOption[] = [];
    const cache = createSlotSearchCache();

    for (const date of candidateDates) {
        if (results.length >= maxResults) break;

        if (groups.length === 1) {
            // Caso simple: un solo tratamiento. Se juntan los horarios libres de TODAS las
            // profesionales del día (sin repetir hora: la profesional se asigna al reservar) y se
            // eligen pocos y repartidos (temprano / medio / tarde). Antes salían 5 horarios
            // pegados del mismo día (13:00, 13:15, 13:30...) y el cliente tenía que ir pidiendo
            // día por día.
            const group = groups[0];
            const byTime = new Map<string, Professional>();
            const timesPerProf = await Promise.all(
                eligiblePerGroup[0].map(prof => getAvailableStartTimes(prof, date, group.durationMinutes, cache))
            );
            eligiblePerGroup[0].forEach((prof, i) => {
                for (const time of filterByPreference(timesPerProf[i], preferMorning)) {
                    if (!byTime.has(time)) byTime.set(time, prof);
                }
            });
            const dayTimes = pickSpreadTimes([...byTime.keys()].sort(), perDay);
            for (const time of dayTimes) {
                if (results.length >= maxResults) break;
                const prof = byTime.get(time)!;
                results.push({
                    sameDay: true,
                    gapMinutes: 0,
                    slots: [{
                        date,
                        time,
                        endTime: addMinutesToTime(time, group.durationMinutes),
                        professionalId: prof.id,
                        professionalName: prof.name,
                        durationMinutes: group.durationMinutes,
                    }],
                });
            }
        } else {
            // Caso multi-tratamiento: buscar combinaciones mismo día, también repartidas
            const dayResults: BookingOption[] = [];
            await findMultiGroupCombinations(
                groups, eligiblePerGroup, date, preferMorning, dayResults, cache, onlyDate ? 200 : 50
            );
            const seen = new Set<string>();
            const unique = dayResults
                .filter(o => {
                    const key = o.slots.map(s => s.time).join('|');
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                })
                .sort((a, b) => a.slots[0].time.localeCompare(b.slots[0].time));
            const picked = pickSpreadTimes(unique.map((_, i) => String(i).padStart(4, '0')), perDay)
                .map(i => unique[Number(i)]);
            for (const opt of picked) {
                if (results.length >= maxResults) break;
                results.push(opt);
            }
        }
    }

    return results;
}

async function findMultiGroupCombinations(
    groups: TreatmentGroup[],
    eligiblePerGroup: Professional[][],
    date: string,
    preferMorning: boolean | undefined,
    results: BookingOption[],
    cache: SlotSearchCache,
    limit: number = MAX_RESULTS
): Promise<void> {
    // Obtener slots disponibles para el primer grupo
    const firstGroup = groups[0];
    for (const firstProf of eligiblePerGroup[0]) {
        const firstTimes = await getAvailableStartTimes(firstProf, date, firstGroup.durationMinutes, cache);
        const filteredFirst = filterByPreference(firstTimes, preferMorning);

        for (const firstTime of filteredFirst) {
            if (results.length >= limit) return;

            const firstEnd = addMinutesToTime(firstTime, firstGroup.durationMinutes);
            const chainSlots: SlotCandidate[] = [{
                date,
                time: firstTime,
                endTime: firstEnd,
                professionalId: firstProf.id,
                professionalName: firstProf.name,
                durationMinutes: firstGroup.durationMinutes,
            }];

            // Intentar encadenar el resto de grupos a continuación
            let currentEnd = firstEnd;
            let valid = true;

            for (let g = 1; g < groups.length; g++) {
                const group = groups[g];
                let found = false;

                for (const prof of eligiblePerGroup[g]) {
                    if (chainSlots.some(s => s.professionalId === prof.id)) continue; // no repetir prof

                    // Intentar arrancar justo después del anterior (+ margen)
                    const earliestStart = addMinutesToTime(currentEnd, GAP_BETWEEN_TREATMENTS_MIN);
                    const times = await getAvailableStartTimes(prof, date, group.durationMinutes, cache);

                    // Buscar el primer slot disponible >= earliestStart
                    const nextTime = times.find(t => timeToDecimal(t) >= timeToDecimal(earliestStart));
                    if (!nextTime) continue;

                    const gapMin = minutesBetween(currentEnd, nextTime);
                    chainSlots.push({
                        date,
                        time: nextTime,
                        endTime: addMinutesToTime(nextTime, group.durationMinutes),
                        professionalId: prof.id,
                        professionalName: prof.name,
                        durationMinutes: group.durationMinutes,
                    });
                    currentEnd = addMinutesToTime(nextTime, group.durationMinutes);
                    found = true;
                    break;
                }

                if (!found) { valid = false; break; }
            }

            if (valid && chainSlots.length === groups.length) {
                const totalGap = chainSlots.slice(1).reduce((acc, slot, i) => {
                    return acc + Math.max(0, minutesBetween(chainSlots[i].endTime, slot.time) - GAP_BETWEEN_TREATMENTS_MIN);
                }, 0);

                results.push({
                    slots: chainSlots,
                    sameDay: true,
                    gapMinutes: totalGap,
                });
            }
        }
    }
}

/** Elige hasta `max` elementos repartidos de una lista ordenada (primero, del medio, último). */
function pickSpreadTimes(sorted: string[], max: number): string[] {
    if (sorted.length <= max) return sorted;
    const picked = new Set<number>();
    for (let i = 0; i < max; i++) picked.add(Math.round((i * (sorted.length - 1)) / (max - 1)));
    return [...picked].sort((a, b) => a - b).map(i => sorted[i]);
}

function filterByPreference(times: string[], preferMorning?: boolean): string[] {
    if (preferMorning === undefined) return times;
    return times.filter(t => {
        const h = timeToDecimal(t);
        return preferMorning ? h < 13 : h >= 13;
    });
}

/** Elige el mejor profesional disponible para un slot concreto (para asignación directa) */
export async function assignBestProfessional(
    treatmentId: string,
    treatmentName: string,
    date: string,
    time: string,
    durationMinutes: number
): Promise<{ professionalId: string; professionalName: string } | null> {
    const profsSnap = await adminDb
        .collection('professionals')
        .where('active', '==', true)
        .get();

    const nameNorm = treatmentName.trim().toLowerCase();
    const candidates: Professional[] = profsSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as Omit<Professional, 'id'>), createdAt: d.data().createdAt?.toDate() || new Date() }))
        .filter(p => {
            if (!p.services?.length) return true;
            if (p.services.includes(treatmentId)) return true;
            return p.services.some(s => s.trim().toLowerCase() === nameNorm);
        });

    // Contar turnos de cada candidato en ese día y elegir el que tenga menos
    const cache = createSlotSearchCache();
    const dayApts = await loadAppointmentsOfDay(cache, date);
    const counts = candidates.map(prof => ({
        prof,
        count: dayApts.filter(a => a.professionalId === prof.id).length,
    }));

    // Filtrar los que tienen ese slot libre
    const timesPerProf = await Promise.all(
        counts.map(entry => getAvailableStartTimes(entry.prof, date, durationMinutes, cache))
    );
    const available = counts.filter((_, i) => timesPerProf[i].includes(time));

    if (!available.length) return null;

    available.sort((a, b) => a.count - b.count);
    return { professionalId: available[0].prof.id, professionalName: available[0].prof.name };
}
