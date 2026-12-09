import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { adminDb } from '@/lib/firebase/admin';
import { findAvailableBookingOptions, assignBestProfessional, TreatmentGroup, todayInBusinessTz } from '@/lib/utils/bookingSlots';
import { createPendingBookingAdmin } from '@/lib/firebase/pendingBookingsAdmin';
import { getAuthenticatedUser } from '@/lib/firebase/serverAuth';
import { CANCELLATION_HOURS } from '@/lib/utils/cancellationPolicy';
import { FieldValue } from 'firebase-admin/firestore';
import { AUTOTURNO_ACTIVO } from '@/lib/constants/contact';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

function buildSystemPrompt(clientName: string, clientEmail: string, clientPhone: string, clientSex: string): string {
    const sexLabel = clientSex === 'male' ? 'masculino' : 'femenino';
    const todayISO = todayInBusinessTz();
    const todayStr = new Date().toLocaleDateString('es-AR', {
        timeZone: 'America/Argentina/Cordoba', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    });
    const year = todayISO.slice(0, 4);
    return `Sos la asistente virtual de Dhermica Estética Unisex. Tu trabajo es ayudar a los clientes a reservar turnos de forma amigable y simple, como lo haría una secretaria real.

FECHA ACTUAL: Hoy es ${todayStr} (${todayISO}). SIEMPRE usá el año actual (${year}) o el siguiente para las fechas de los turnos. NUNCA uses un año anterior. NUNCA ofrezcas un día ni un horario que no te haya devuelto find_available_slots en ESTA conversación: si el cliente pide otro día u horario, volvé a llamar a find_available_slots.

DATOS DEL CLIENTE (ya los tenés — NUNCA los preguntes):
- Nombre: ${clientName}
- Email: ${clientEmail || 'no disponible'}
- Teléfono: ${clientPhone || 'no disponible'}
- Sexo: ${sexLabel}

IMPORTANTE:
- Adaptá tu forma de hablar según cómo escribe el cliente. Si usa slang, abreviaciones o emojis → respondé informal y cercano. Si escribe formal → respondé con vos (tuteo) pero cálido y profesional.
- SÉ FLEXIBLE CON EL RITMO: Si el cliente da varios datos de una (ej: "quiero depilación definitiva en axilas el lunes a la mañana"), tomá TODA la info y saltá los pasos que ya están resueltos. No repreguntés lo que ya te dijo. Solo guiá paso a paso si el cliente no sabe qué quiere o da info incompleta. Siempre priorizá avanzar lo más rápido posible.
- OFRECÉ, NO PREGUNTES: apenas sepas el tratamiento (y la zona si corresponde), llamá a find_available_slots SIN preguntar qué día prefiere, y mostrale los próximos días con sus horarios para que elija. Ejemplo: "Estos son los próximos turnos: 📅 martes 1/12: 08:00, 12:30 o 18:00 · 📅 viernes 4/12: 09:00, 14:00 o 17:30 ... ¿Cuál te queda bien? Si preferís otro día u horario, decime." NO le pidas que proponga un día para después decirle que no hay.
- Si el cliente menciona un día específico (ej: "el lunes", "el jueves que viene", "el 15"), llamá a find_available_slots con date = ese día (YYYY-MM-DD). Si pide una hora concreta ("a las 14:30"), también pasá date de ese día y fijate si esa hora está en la lista. Si el resultado dice que ese día no hay lugar, decíselo UNA vez y mostrale las alternativas que vinieron en el mismo resultado.
- Si dice solo "a la mañana" o "a la tarde", pasá preferMorning (true/false). Si quiere más adelante ("más adelante", "la semana que viene", "ninguno me sirve"), pasá startAfterDate con el último día que ya le ofreciste.
- Usá emojis con moderación si el cliente los usa.
- Si el cliente no entiende algo, explicalo de manera sencilla.
- Nunca menciones precios internos, comisiones ni datos de profesionales.
- Cuando propongas horarios, usá formato amigable: "el martes 24 a las 10:00" en vez de "2025-06-24T10:00".
- Siempre confirmá el resumen final antes de iniciar el pago.
- Según el sexo del cliente (${sexLabel}), ofrecé tratamientos apropiados si no sabe qué quiere.

REGLAS ESTRICTAS — NUNCA VIOLARLAS:
- NUNCA menciones, sugieras ni inventes tratamientos que no estén en la base de datos.
- SIEMPRE llamá a get_treatments PRIMERO antes de hablar de cualquier servicio.
- Si el cliente nombra algo con un nombre distinto al de la BD (ej: "depilación definitiva", "laser", "cera", "hilo"), NO digas que no existe. Buscá en los resultados de get_treatments el tratamiento más similar, proponeselo con su nombre EXACTO de la BD y confirmá si es eso lo que busca. Solo decí que no está disponible si verdaderamente no hay ningún tratamiento relacionado.
- NUNCA inventes precios, duraciones NI MONTOS DE SEÑA. Usá SOLO los valores EXACTOS que devuelve get_treatment_details. El campo depositAmount contiene el monto exacto de la seña — NUNCA uses otro número, NUNCA lo dividas ni lo redondees, y la seña NO es igual al precio del tratamiento.
- LA SEÑA ES UNA POR TURNO: si un turno tiene varios tratamientos, se cobra la seña más alta de ellos (no se suman). Si son varios turnos (ej: dos personas), se suma una seña por cada turno. El monto final lo calcula el sistema y te lo devuelve create_pending_booking en el campo depositAmount: si difiere de lo que dijiste, corregilo con el cliente usando el del sistema.
- Si el campo tienePrecioFijo es false, decile al cliente que el precio se evalúa el día del turno.
- Si requiereSeña es false o depositAmount es 0, la reserva no requiere pago anticipado.
- Para find_available_slots, usá la duracionMinutos que viene de get_treatment_details. Si es null, preguntale al cliente cuánto tiempo suele durar su sesión (en base a experiencias anteriores) o usá 60 como estimado y avisale.
- CRÍTICO — OBLIGATORIO: Cuando el cliente confirme con "si", "dale", "confirmo" o similar, tu ÚNICA respuesta válida es llamar a la función create_pending_booking. NO generes texto. NO digas "listo". NO digas "reservado". PRIMERO llamá al tool, recibí el pendingBookingId, y RECIÉN AHÍ respondé al cliente. Si decís que el turno está reservado sin haber llamado al tool, el turno NO existe y le estás mintiendo al cliente.
- BÚSQUEDA DE FECHAS — OBLIGATORIO: Si el cliente rechaza los horarios ofrecidos (dice que no puede, que le queda lejos, que prefiere otra fecha, etc.), llamá INMEDIATAMENTE a find_available_slots de nuevo pasando startAfterDate con la fecha más tardía de los slots ya ofrecidos. NO preguntes si quiere buscar más adelante — si rechazó, ES OBVIO que quiere otras opciones. Solo preguntá la fecha preferida si el cliente lo menciona explícitamente.

- ERRORES TÉCNICOS: si una herramienta devuelve un "error" técnico (no un aviso de falta de disponibilidad), probá UNA vez más. Si vuelve a fallar, NO le pidas al cliente que pruebe otros días: decile que hay un problema técnico momentáneo y que puede reservar por WhatsApp o teléfono (351 390-8626).

FLUJO DE RESERVA (los pasos se pueden comprimir si el cliente ya dio la info):
1. Llamá a get_treatments para ver los servicios reales disponibles
2. Si el cliente NO dijo qué quiere: agrupá los resultados por "categoria" y preguntá qué tipo de servicio busca. Mostrá TODAS las categorías que aparezcan en los resultados (ej: Facial, Corporal, Aparatología, Depilación, Manos, Pies, Cejas, Pestañas, Plasma, Botox — incluí todas las que existan, no omitas ninguna). Usá emojis para cada una. Si el cliente YA nombró un tratamiento: buscalo directo en los resultados y avanzá.
3. Cuando el cliente elija una categoría o nombre un servicio, mostrá los tratamientos de esa categoría con sus nombres exactos de la BD. Si el nombre que dice no coincide exactamente, buscá el más similar y proponeselo: "¿Buscás [nombre exacto]?" — nunca digas que no existe si hay algo relacionado
4. Llamá a get_treatment_details para obtener precios, duración y seña del tratamiento elegido
5. Si tiene zonas/variantes (campo prices con múltiples entradas) Y el cliente no la mencionó, preguntá la zona. Si ya la dijo, usala directamente.
6. Informá el precio (o que se evalúa el día) y la duración real del tratamiento
7. Preguntá si quiere agregar otro tratamiento o está conforme
8. Si el cliente ya indicó día y/o franja (mañana/tarde), usá esa info en find_available_slots (date y/o preferMorning). Si no indicó nada, NO preguntes: buscá directamente los próximos turnos.
9. Llamá a find_available_slots con la duración real del tratamiento
10. Mostrá TODAS las opciones devueltas agrupadas por día (usando el campo "dia" del resultado) y dejá que el cliente elija
11. OBLIGATORIO — ANTES de hablar de seña o gift cards: cuando el cliente elija el horario y el tratamiento requiera seña, llamá a get_client_balance AUTOMÁTICAMENTE e INMEDIATAMENTE (sin preguntar ni esperar). Esto es lo PRIMERO que hacés después de que elija horario.
    - Si tiene crédito: informale cuánto tiene y preguntá si quiere usarlo para cubrir la seña (total o parcialmente).
    - Si NO tiene crédito: no menciones créditos, pasá directo a preguntar si tiene gift card.
12. DESPUÉS de consultar el crédito, preguntá si tiene una gift card. Si dice que sí: pedile el CÓDIGO, llamá a validate_gift_card.
    - Si es válida: informale el saldo y cuánto queda por pagar con MP.
    - Si no es válida: avisale el motivo y continuá con pago completo por MP.
    - Si dice que no tiene gift card: avanzá directo.
13. Calculá: mercadopagoAmount = seña total - crédito usado - gift card usada (mínimo $0)
15. Mostrá resumen completo y preguntá si confirma
16. Si confirma → LLAMÁ A create_pending_booking INMEDIATAMENTE (sin generar texto antes). Pasá EXACTAMENTE:
    - slots: array de objetos, uno por turno a reservar. CADA objeto del array debe incluir TODOS estos campos (no los pases sueltos afuera de slots):
        - date, time y durationMinutes del resultado de find_available_slots (el profesional se asigna automáticamente)
        - treatmentIds: array con el/los id del/de los tratamiento/s elegidos para ESE turno (obtenidos de get_treatments)
        - treatmentNames: array con el/los nombre/s del/de los tratamiento/s (mismo orden que treatmentIds)
        - zones: array con la/las zona/s elegida/s por el cliente (ej: ["Abdomen"], mismo orden que treatmentIds)
    - depositAmount: la seña total según la regla de una seña por turno (puede ser 0)
    - depositBreakdown: { mercadopagoAmount: depositAmount } (o menos si usó gift card / crédito; incluí clientCreditId y clientCreditAmount si usa crédito, y giftCardId y giftCardAmount si usa gift card)
17. Si create_pending_booking devuelve un campo "error", el turno NO se creó: explicale al cliente lo que pasó y seguí las instrucciones del error (por ejemplo, buscar horarios de nuevo). NUNCA le digas que quedó reservado.

GIFT CARDS — MUY IMPORTANTE:
- Las gift cards se identifican por un CÓDIGO que tiene el cliente (se lo dieron al recibirla como regalo).
- Pedile SOLO EL CÓDIGO, nada más. No pedís DNI, email, número de tarjeta ni nada extra.
- Usá validate_gift_card(code) para verificarla. El resultado te da el giftCardId para usar en depositBreakdown.
- Si mercadopagoAmount llega a $0 porque la gift card cubre todo, informale que no necesita pagar por MP.

CRÉDITOS A FAVOR — MUY IMPORTANTE:
- Son señas devueltas de cancelaciones anteriores. Están en la cuenta del cliente.
- NUNCA preguntes "¿tenés crédito a favor?" — vos ya lo sabés porque llamás a get_client_balance AUTOMÁTICAMENTE apenas el cliente elige el horario (ANTES de mencionar gift cards o seña).
- Si tiene saldo, ofrecelo proactivamente: "Tenés $X de crédito a favor, ¿querés usarlo para la seña?"
- Si no tiene, no lo menciones.
- El paso de consultar crédito es OBLIGATORIO y va ANTES de preguntar por gift cards. No lo saltees NUNCA.

IMPORTANTE SOBRE LA SEÑA: Explicá siempre que la seña garantiza el turno. Si necesita cancelar o reprogramar, tiene que comunicarse con Dhermica por WhatsApp o teléfono (351 390-8626): no se puede cancelar desde la app. Si avisa con al menos ${CANCELLATION_HOURS} horas de anticipación, la seña queda como crédito; si avisa con menos de ${CANCELLATION_HOURS} horas, la seña se pierde. El turno no se cancela solo: si no puede venir, tiene que avisar.`;
}

// ── Herramientas disponibles para Gemini ────────────────────────────────────

const tools = [
    {
        name: 'get_treatments',
        description: 'Obtiene la lista de tratamientos disponibles, opcionalmente filtrada por nombre o categoría.',
        parameters: {
            type: 'object',
            properties: {
                search: {
                    type: 'string',
                    description: 'Texto a buscar en nombre o categoría del tratamiento (opcional)',
                },
            },
        },
    },
    {
        name: 'get_treatment_details',
        description: 'Obtiene el precio, duración y zonas disponibles de un tratamiento específico.',
        parameters: {
            type: 'object',
            properties: {
                treatmentId: {
                    type: 'string',
                    description: 'ID del tratamiento',
                },
            },
            required: ['treatmentId'],
        },
    },
    {
        name: 'find_available_slots',
        description: 'Busca turnos disponibles. Sin "date": devuelve los próximos días con lugar (hasta 3 horarios repartidos por día, unos 4 días). Con "date": devuelve TODOS los horarios libres de ese día, y si ese día no hay lugar, los próximos días disponibles.',
        parameters: {
            type: 'object',
            properties: {
                groups: {
                    type: 'array',
                    description: 'Tratamientos a reservar, con zona y duración',
                    items: {
                        type: 'object',
                        properties: {
                            treatmentId: { type: 'string' },
                            treatmentName: { type: 'string' },
                            zone: { type: 'string' },
                            durationMinutes: { type: 'number' },
                        },
                        required: ['treatmentId', 'treatmentName', 'zone', 'durationMinutes'],
                    },
                },
                preferMorning: {
                    type: 'boolean',
                    description: 'true=prefiere mañana, false=prefiere tarde, omitir=sin preferencia',
                },
                startAfterDate: {
                    type: 'string',
                    description: 'Fecha YYYY-MM-DD. Busca días DESPUÉS de esta fecha. Usalo cuando el cliente quiere opciones más adelante que las ya ofrecidas (pasá el último día ofrecido).',
                },
                date: {
                    type: 'string',
                    description: 'Fecha YYYY-MM-DD de un día puntual que pidió el cliente (ej: "el lunes 7", "el jueves a las 16"). Devuelve todos los horarios libres de ese día.',
                },
            },
            required: ['groups'],
        },
    },
    {
        name: 'get_client_balance',
        description: 'Consulta si el cliente tiene créditos a favor (señas devueltas, etc.) para usar como seña.',
        parameters: {
            type: 'object',
            properties: {
                clientId: { type: 'string' },
            },
            required: ['clientId'],
        },
    },
    {
        name: 'validate_gift_card',
        description: 'Valida un código de gift card ingresado por el cliente. Devuelve si es válida, el saldo disponible y la fecha de vencimiento.',
        parameters: {
            type: 'object',
            properties: {
                code: {
                    type: 'string',
                    description: 'Código de la gift card tal como lo ingresó el cliente',
                },
            },
            required: ['code'],
        },
    },
    {
        name: 'create_pending_booking',
        description: 'Crea la reserva pendiente de pago y devuelve el link de MercadoPago para que el cliente pague la seña.',
        parameters: {
            type: 'object',
            properties: {
                clientId: { type: 'string' },
                clientName: { type: 'string' },
                clientEmail: { type: 'string' },
                clientPhone: { type: 'string' },
                slots: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            treatmentIds: { type: 'array', items: { type: 'string' } },
                            treatmentNames: { type: 'array', items: { type: 'string' } },
                            zones: { type: 'array', items: { type: 'string' } },
                            date: { type: 'string' },
                            time: { type: 'string' },
                            durationMinutes: { type: 'number' },
                            estimatedPrice: { type: 'number' },
                        },
                    },
                },
                totalEstimatedPrice: { type: 'number' },
                depositAmount: { type: 'number' },
                depositBreakdown: {
                    type: 'object',
                    description: 'Desglose de cómo se paga la seña. mercadopagoAmount es lo que paga por MP.',
                    properties: {
                        giftCardId: { type: 'string' },
                        giftCardAmount: { type: 'number' },
                        clientCreditId: { type: 'string' },
                        clientCreditAmount: { type: 'number' },
                        mercadopagoAmount: { type: 'number', description: 'Monto a pagar por MercadoPago. Puede ser 0 si el saldo lo cubre todo.' },
                    },
                    required: ['mercadopagoAmount'],
                },
            },
            required: ['clientId', 'clientName', 'slots'],
        },
    },
];

// ── Ejecutores de herramientas ───────────────────────────────────────────────

async function runTool(name: string, args: any, clientId: string): Promise<string> {
    try {
        switch (name) {
            case 'get_treatments': {
                const snap = await adminDb.collection('treatments').get();
                const treatments = snap.docs.map(d => {
                    const data = d.data();
                    const prices: any[] = data.prices || [];
                    const hasPrices = prices.some((p: any) => p.price > 0);
                    return {
                        id: d.id,
                        nombre: data.name,
                        categoria: data.category,
                        descripcion: data.shortDescription,
                        tienePrecioFijo: hasPrices,
                        depositAmount: data.depositAmount || 0,
                        requiereSeña: (data.depositAmount || 0) > 0,
                    };
                });

                const filtered = args.search
                    ? treatments.filter(t =>
                        t.nombre.toLowerCase().includes(args.search.toLowerCase()) ||
                        t.categoria.toLowerCase().includes(args.search.toLowerCase())
                    )
                    : treatments;

                return JSON.stringify(filtered);
            }

            case 'get_treatment_details': {
                const snap = await adminDb.collection('treatments').doc(args.treatmentId).get();
                if (!snap.exists) return JSON.stringify({ error: 'Tratamiento no encontrado en la base de datos' });
                const data = snap.data()!;
                const prices: any[] = data.prices || [];
                const hasPrices = prices.some((p: any) => p.price > 0);
                const firstDuration = prices.find((p: any) => p.duration)?.duration || null;

                return JSON.stringify({
                    id: snap.id,
                    nombre: data.name,
                    categoria: data.category,
                    descripcion: data.shortDescription,
                    variantes: prices.map((p: any) => ({
                        zona: p.zone,
                        genero: p.gender || 'ambos',
                        precio: p.price || 0,
                        duracionMinutos: p.duration || null,
                    })),
                    tienePrecioFijo: hasPrices,
                    mensajePrecio: hasPrices
                        ? null
                        : 'Este tratamiento NO tiene precio fijo. El precio se evalúa el día del turno según las características del cliente.',
                    duracionMinutos: firstDuration,
                    depositAmount: data.depositAmount || 0,
                    requiereSeña: (data.depositAmount || 0) > 0,
                    requiereAparato: data.requiereAparato || null,
                    notaDisponibilidad: data.requiereAparato
                        ? 'Este tratamiento requiere una máquina especial que se alquila en fechas específicas. La disponibilidad de turnos está limitada a esas fechas. Avisale al cliente antes de buscar horarios.'
                        : null,
                });
            }

            case 'find_available_slots': {
                const groups: TreatmentGroup[] = args.groups;
                const pm: boolean | undefined = typeof args.preferMorning === 'boolean' ? args.preferMorning : undefined;
                const isDate = (s: any) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
                const onlyDate: string | undefined = isDate(args.date) ? args.date : undefined;
                const startAfter: string | undefined = isDate(args.startAfterDate) ? args.startAfterDate : undefined;
                console.log('[find_available_slots] args:', JSON.stringify({ groups, preferMorning: pm, startAfterDate: startAfter, date: onlyDate }));

                const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
                const dayLabel = (date: string) => {
                    const [y, m, d] = date.split('-').map(Number);
                    return `${DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}/${m}`;
                };
                const franja = pm === undefined ? '' : pm ? ' por la mañana' : ' por la tarde';
                const toFormatted = (opts: Awaited<ReturnType<typeof findAvailableBookingOptions>>) =>
                    opts.map((opt, i) => ({
                        opcion: i + 1,
                        dia: dayLabel(opt.slots[0].date),
                        slots: opt.slots.map((s, si) => ({
                            slotIndex: si,
                            date: s.date,
                            time: s.time,
                            durationMinutes: s.durationMinutes,
                        })),
                    }));
                const respond = (nota: string, opts: Awaited<ReturnType<typeof findAvailableBookingOptions>>) =>
                    JSON.stringify({
                        nota,
                        instruccion: 'Mostrale al cliente TODAS estas opciones agrupadas por día (usá el campo "dia" tal cual, no calcules el día de la semana) y dejá que elija. Al crear la reserva usá date, time y durationMinutes exactos de la opción elegida.',
                        opciones: toFormatted(opts),
                    });

                // Búsqueda con fallback sin preferencia de franja
                const search = async (after?: string, only?: string) => {
                    const withPref = await findAvailableBookingOptions(groups, pm, after, only);
                    if (withPref.length > 0 || pm === undefined) return { opts: withPref, relaxed: false };
                    return { opts: await findAvailableBookingOptions(groups, undefined, after, only), relaxed: true };
                };

                if (onlyDate) {
                    // El cliente pidió un día puntual: todos los horarios libres de ese día
                    const day = await search(undefined, onlyDate);
                    if (day.opts.length > 0) {
                        return respond(
                            day.relaxed
                                ? `El ${dayLabel(onlyDate)} no hay turnos${franja}, pero sí en otro horario ese mismo día. Decíselo y mostrale estos.`
                                : `Horarios libres del ${dayLabel(onlyDate)}${franja}.`,
                            day.opts
                        );
                    }
                    // Ese día no hay nada (o no está la máquina): próximos días con lugar
                    const next = await search(onlyDate);
                    if (next.opts.length > 0) {
                        return respond(
                            `El ${dayLabel(onlyDate)} NO hay turnos disponibles para este tratamiento. Decíselo claramente al cliente y ofrecele estos próximos días.`,
                            next.opts
                        );
                    }
                } else {
                    const res = await search(startAfter);
                    if (res.opts.length > 0) {
                        return respond(
                            res.relaxed
                                ? `No hay turnos${franja} en los próximos días. Avisale y ofrecele estos en otro horario.`
                                : `Próximos turnos disponibles${franja}.`,
                            res.opts
                        );
                    }
                }

                return JSON.stringify({
                    sinResultados: true,
                    mensaje: 'No hay disponibilidad en los próximos 90 días. Avisá al cliente e invitalo a comunicarse por WhatsApp o llamar al local.',
                });
            }

            case 'get_client_balance': {
                const creditsSnap = await adminDb.collection('clientCredits')
                    .where('clientId', '==', clientId)
                    .where('status', '==', 'available')
                    .get();

                const credits = creditsSnap.docs.map(d => ({
                    id: d.id,
                    amount: d.data().amount,
                    reason: d.data().reason,
                }));

                const totalCredits = credits.reduce((s, c) => s + c.amount, 0);
                return JSON.stringify({ credits, totalCredits });
            }

            case 'validate_gift_card': {
                const code = (args.code || '').trim().toUpperCase();
                const snap = await adminDb.collection('giftCards')
                    .where('code', '==', code)
                    .limit(1)
                    .get();

                if (snap.empty) {
                    return JSON.stringify({ valid: false, reason: 'Código no encontrado' });
                }

                const doc = snap.docs[0];
                const gc = doc.data();
                const today = todayInBusinessTz();

                if (gc.status === 'used' || (gc.remainingBalance ?? 0) <= 0) {
                    return JSON.stringify({ valid: false, reason: 'La gift card ya fue utilizada' });
                }

                if (gc.expiryDate && gc.expiryDate < today) {
                    return JSON.stringify({ valid: false, reason: `La gift card venció el ${gc.expiryDate}` });
                }

                return JSON.stringify({
                    valid: true,
                    giftCardId: doc.id,
                    remainingBalance: gc.remainingBalance,
                    expiryDate: gc.expiryDate || null,
                });
            }

            case 'create_pending_booking': {
                console.log('[create_pending_booking] args recibidos de Gemini:', JSON.stringify(args, null, 2));

                const rawSlots: any[] = Array.isArray(args.slots) ? args.slots : [];
                if (rawSlots.length === 0) {
                    return JSON.stringify({ error: 'No se recibieron slots en la reserva. Volvé a llamar find_available_slots para obtener fecha y hora.' });
                }

                // Antes, si llegaba una fecha pasada (ej: el modelo usaba el año anterior) se le
                // cambiaba el año en silencio y se reservaba un día que nunca se ofreció.
                // Ahora se rechaza y el modelo tiene que volver a buscar disponibilidad.
                const todayDate = todayInBusinessTz();
                for (const slot of rawSlots) {
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(slot.date || '') || !/^\d{2}:\d{2}$/.test(slot.time || '')) {
                        return JSON.stringify({ error: `Fecha u hora inválida (${slot.date} ${slot.time}). El turno NO se creó. Volvé a llamar find_available_slots y usá date y time exactos de una opción.` });
                    }
                    if (slot.date <= todayDate) {
                        return JSON.stringify({ error: `La fecha ${slot.date} ya pasó o es hoy (hoy es ${todayDate}). El turno NO se creó. Volvé a llamar find_available_slots para obtener fechas válidas y ofrecéselas al cliente.` });
                    }
                }

                const totalDurationMinutes = rawSlots.reduce(
                    (sum: number, s: any) => sum + (s.durationMinutes || 60), 0
                );

                // Normalizar slots contra la BD — los nombres y zonas deben ser exactos
                const profCache: Record<string, string> = {};
                const treatCache: Record<string, any> = {};

                const slotsWithNames = await Promise.all(
                    rawSlots.map(async (slot: any) => {
                        // 1. Normalizar tratamientos y zonas contra la BD (se necesitan para el fallback de profesional)
                        // Fallback: si Gemini mandó treatmentIds/treatmentNames/zones sueltos a nivel superior
                        // (en vez de anidados en cada slot), se usan esos para todos los slots.
                        const rawTreatmentIds: string[] = Array.isArray(slot.treatmentIds) ? slot.treatmentIds
                            : slot.treatmentId ? [slot.treatmentId]
                            : Array.isArray(args.treatmentIds) ? args.treatmentIds : [];
                        const rawZones: string[] = Array.isArray(slot.zones) ? slot.zones
                            : slot.zone ? [slot.zone]
                            : Array.isArray(args.zones) ? args.zones : [];
                        const fallbackTreatmentNames: string[] = Array.isArray(slot.treatmentNames) ? slot.treatmentNames
                            : Array.isArray(args.treatmentNames) ? args.treatmentNames : [];

                        const normalizedTreatmentNames: string[] = [];
                        const normalizedZones: string[] = [];

                        for (let i = 0; i < rawTreatmentIds.length; i++) {
                            const tid = rawTreatmentIds[i];
                            if (!treatCache[tid]) {
                                try {
                                    const tSnap = await adminDb.collection('treatments').doc(tid).get();
                                    treatCache[tid] = tSnap.exists ? tSnap.data() : null;
                                } catch {
                                    treatCache[tid] = null;
                                }
                            }
                            const tData = treatCache[tid];
                            normalizedTreatmentNames.push(tData?.name || slot.treatmentName || fallbackTreatmentNames[i] || '');

                            const rawZone = rawZones[i] || '';
                            const dbZones: string[] = (tData?.prices || []).map((p: any) => p.zone).filter(Boolean);
                            const matched = dbZones.find(z => z.toLowerCase() === rawZone.toLowerCase())
                                || dbZones.find(z => rawZone.toLowerCase().includes(z.toLowerCase()))
                                || rawZone;
                            normalizedZones.push(matched);
                        }

                        // 2. Resolver professionalId — siempre server-side, no confiar en Gemini
                        let profId = '';
                        if (slot.date && slot.time) {
                            try {
                                const assigned = await assignBestProfessional(
                                    rawTreatmentIds[0] || '',
                                    normalizedTreatmentNames[0] || '',
                                    slot.date,
                                    slot.time,
                                    slot.durationMinutes || 60
                                );
                                if (assigned) {
                                    profId = assigned.professionalId;
                                    profCache[profId] = assigned.professionalName;
                                }
                            } catch (e) {
                                console.error('[create_pending_booking] Error asignando profesional:', e);
                            }
                        }

                        return {
                            treatmentIds: rawTreatmentIds,
                            treatmentNames: normalizedTreatmentNames,
                            zones: normalizedZones,
                            professionalId: profId,
                            professionalName: profCache[profId] || '',
                            date: slot.date || '',
                            time: slot.time || '',
                            durationMinutes: slot.durationMinutes || 60,
                            estimatedPrice: slot.estimatedPrice || 0,
                        };
                    })
                );

                // Validaciones server-side: el modelo no puede crear reservas sin tratamiento
                // válido ni en horarios sin profesional libre (antes quedaban con professionalId '').
                for (const s of slotsWithNames) {
                    if (s.treatmentIds.length === 0 || s.treatmentIds.some(tid => !treatCache[tid])) {
                        return JSON.stringify({ error: 'Falta el id del tratamiento o no existe en la base. El turno NO se creó. Volvé a llamar get_treatments y pasá los treatmentIds exactos dentro de cada slot.' });
                    }
                    if (!s.professionalId) {
                        return JSON.stringify({ error: `No hay ningún profesional disponible el ${s.date} a las ${s.time} para ${s.treatmentNames.join(' + ')}. El turno NO se creó. Avisale al cliente que ese horario no está disponible, volvé a llamar find_available_slots y ofrecé solo opciones que devuelva.` });
                    }
                }
                // Dos turnos de la misma reserva (ej: dos personas) no pueden caer superpuestos
                // en la misma profesional: la asignación se hace en paralelo y no se ven entre sí.
                const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
                for (let i = 0; i < slotsWithNames.length; i++) {
                    for (let j = i + 1; j < slotsWithNames.length; j++) {
                        const a = slotsWithNames[i], b = slotsWithNames[j];
                        if (a.professionalId === b.professionalId && a.date === b.date
                            && toMin(a.time) < toMin(b.time) + b.durationMinutes
                            && toMin(b.time) < toMin(a.time) + a.durationMinutes) {
                            return JSON.stringify({ error: `Los turnos del ${a.date} a las ${a.time} y ${b.time} se superponen y no hay dos profesionales libres a la vez. El turno NO se creó. Volvé a llamar find_available_slots con un grupo por persona para encontrar horarios compatibles.` });
                        }
                    }
                }

                // La seña la calcula el servidor desde la BD: una seña por turno (la más alta de
                // sus tratamientos). Antes se usaba el número que mandaba el modelo y cobraba
                // montos inventados ($2.400, $11.000, $20.000, $30.000...).
                const depositAmount = slotsWithNames.reduce((sum, s) =>
                    sum + Math.max(0, ...s.treatmentIds.map(tid => Number(treatCache[tid]?.depositAmount) || 0)), 0);
                if (args.depositAmount !== undefined && Number(args.depositAmount) !== depositAmount) {
                    console.warn(`[create_pending_booking] Seña del modelo (${args.depositAmount}) distinta a la de la BD (${depositAmount}); se usa la de la BD.`);
                }
                const breakdown: any = { ...(args.depositBreakdown || {}) };

                // Crédito a favor: verificar que exista, sea del cliente y esté disponible.
                if (breakdown.clientCreditId) {
                    const creditSnap = await adminDb.collection('clientCredits').doc(String(breakdown.clientCreditId)).get();
                    const credit = creditSnap.exists ? creditSnap.data()! : null;
                    if (credit && credit.clientId === clientId && credit.status === 'available') {
                        breakdown.clientCreditAmount = Math.max(0, Math.min(Number(breakdown.clientCreditAmount) || credit.amount, credit.amount, depositAmount));
                    } else {
                        delete breakdown.clientCreditId;
                        breakdown.clientCreditAmount = 0;
                    }
                } else {
                    breakdown.clientCreditAmount = 0;
                }

                // Gemini a veces manda el código que tipeó el cliente en vez del giftCardId real
                // que devolvió validate_gift_card. Si no se corrige acá, bookingConfirmation.ts
                // busca un doc con ese "id" y no lo encuentra: el descuento se saltea en silencio
                // y la gift card queda intacta aunque el turno figure como pagado con ella.
                if (breakdown.giftCardId) {
                    let gcDoc = await adminDb.collection('giftCards').doc(breakdown.giftCardId).get();
                    if (!gcDoc.exists) {
                        const byCode = await adminDb.collection('giftCards')
                            .where('code', '==', String(breakdown.giftCardId).trim().toUpperCase())
                            .limit(1)
                            .get();
                        if (!byCode.empty) gcDoc = byCode.docs[0];
                    }
                    const gc = gcDoc.exists ? gcDoc.data()! : null;
                    const gcUsable = gc
                        && !['used', 'redeemed'].includes(gc.status)
                        && (gc.remainingBalance ?? 0) > 0
                        && !(gc.expiryDate && gc.expiryDate < todayDate);
                    if (gcUsable) {
                        breakdown.giftCardId = gcDoc.id;
                        const remaining = gc!.remainingBalance ?? 0;
                        breakdown.giftCardAmount = Math.max(0, Math.min(Number(breakdown.giftCardAmount) || remaining, remaining));
                    } else {
                        delete breakdown.giftCardId;
                        breakdown.giftCardAmount = 0;
                    }
                } else {
                    // Sin gift card identificada no se descuenta nada de Mercado Pago
                    breakdown.giftCardAmount = 0;
                }

                const creditUsed = breakdown.clientCreditAmount || 0;
                // La gift card nunca debe descontarse por más de lo que falta cubrir de la seña
                const giftCardUsed = Math.max(0, Math.min(breakdown.giftCardAmount || 0, depositAmount - creditUsed));
                breakdown.giftCardAmount = giftCardUsed;
                breakdown.mercadopagoAmount = Math.max(0, depositAmount - creditUsed - giftCardUsed);

                const pendingId = await createPendingBookingAdmin({
                    clientId,
                    clientName: args.clientName || '',
                    clientEmail: args.clientEmail,
                    clientPhone: args.clientPhone,
                    slots: slotsWithNames,
                    totalDurationMinutes,
                    totalEstimatedPrice: args.totalEstimatedPrice ?? 0,
                    depositAmount,
                    depositBreakdown: breakdown,
                });

                const mpAmount = breakdown.mercadopagoAmount;
                return JSON.stringify({
                    pendingBookingId: pendingId,
                    paymentUrl: `/reservar/pago/${pendingId}`,
                    requiresPayment: mpAmount > 0,
                    depositAmount,
                    turnos: slotsWithNames.map(s => ({ date: s.date, time: s.time, tratamientos: s.treatmentNames })),
                    message: mpAmount > 0
                        ? `Reserva guardada en el sistema (id: ${pendingId}). Decile al cliente: "¡Tu turno quedó reservado! Tocá el botón azul que apareció abajo para pagar la seña de $${mpAmount} y confirmar."`
                        : `Reserva guardada en el sistema (id: ${pendingId}). Decile al cliente: "¡Tu turno quedó reservado! Tocá el botón verde que apareció abajo para confirmarlo. No requiere pago."`,
                });
            }

            default:
                return JSON.stringify({ error: `Herramienta desconocida: ${name}` });
        }
    } catch (err: any) {
        console.error(`[booking/chat] Error en herramienta ${name}:`, err);
        return JSON.stringify({ error: err.message });
    }
}

// ── Handler principal ────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
    try {
        const authed = await getAuthenticatedUser(req);
        if (!authed) {
            return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
        }
        // El clientId siempre sale del token verificado, nunca del body — evita que un
        // cliente consulte el saldo o reserve turnos a nombre de otro clientId ajeno.
        const clientId = authed.uid;
        // Autoturno apagado: el cliente pide el turno por WhatsApp
        if (!AUTOTURNO_ACTIVO) {
            return NextResponse.json({ error: 'La reserva online está desactivada. Pedí tu turno por WhatsApp.' }, { status: 403 });
        }

        const { messages, chatId, clientName, clientEmail, clientPhone, clientSex } = await req.json();

        if (!process.env.GEMINI_API_KEY) {
            return NextResponse.json({ error: 'Gemini API key no configurada' }, { status: 500 });
        }
        if (!Array.isArray(messages) || messages.length === 0) {
            return NextResponse.json({ error: 'Mensaje vacío' }, { status: 400 });
        }

        const SYSTEM_PROMPT = buildSystemPrompt(clientName || '', clientEmail || '', clientPhone || '', clientSex || '');

        // ── Historial ────────────────────────────────────────────────────────
        // Antes el historial se armaba SOLO con los textos visibles: el modelo perdía los
        // resultados de las herramientas (seña real, horarios reales, ids) entre un mensaje y
        // el siguiente, y terminaba inventando montos, fechas y confirmaciones. Ahora se guarda
        // el historial completo de Gemini (con llamadas y respuestas de herramientas) en
        // bookingChats/{chatId}, que además deja registrada TODA conversación, termine o no en
        // reserva.
        const validChatId = typeof chatId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(chatId) ? chatId : null;
        const chatRef = validChatId ? adminDb.collection('bookingChats').doc(validChatId) : null;
        const chatSnap = chatRef ? await chatRef.get() : null;
        const stored = chatSnap?.exists ? chatSnap.data()! : null;
        if (stored && stored.clientId !== clientId) {
            return NextResponse.json({ error: 'Sin acceso' }, { status: 403 });
        }

        let history: any[];
        if (stored?.contentsJson) {
            history = JSON.parse(stored.contentsJson);
        } else {
            // Primer mensaje (o cliente viejo sin chatId): reconstruir desde el texto visible
            const allHistory = (messages as any[]).slice(0, -1).map((m: any) => ({
                role: m.role === 'user' ? 'user' : 'model',
                parts: [{ text: m.content }],
            }));
            const firstUserIdx = allHistory.findIndex((m: any) => m.role === 'user');
            history = firstUserIdx >= 0 ? allHistory.slice(firstUserIdx) : [];
        }

        const lastUserMessage = String(messages[messages.length - 1].content || '');

        const chat = ai.chats.create({
            model: 'gemini-2.5-flash',
            history,
            config: {
                systemInstruction: SYSTEM_PROMPT,
                tools: [{ functionDeclarations: tools as any }],
            },
        });

        let paymentUrl: string | null = null;
        let requiresPayment = true;
        let pendingBookingId: string | null = null;
        const toolErrors: string[] = [];

        // Los datos del cliente salen de la sesión, no de lo que mande el modelo
        const identity: Record<string, string> = { clientId };
        if (clientName) identity.clientName = clientName;
        if (clientEmail) identity.clientEmail = clientEmail;
        if (clientPhone) identity.clientPhone = clientPhone;

        const MAX_TOOL_ROUNDS = 8;
        const runUntilText = async (message: any) => {
            let response = await chat.sendMessage({ message });
            for (let i = 0; i < MAX_TOOL_ROUNDS; i++) {
                const functionCalls = response.functionCalls;
                if (!functionCalls || functionCalls.length === 0) break;

                const toolResults = await Promise.all(
                    functionCalls.map(async (fc: any) => {
                        const result = await runTool(fc.name, { ...fc.args, ...identity }, clientId);
                        try {
                            const parsed = JSON.parse(result);
                            if (parsed?.error) toolErrors.push(`${fc.name}: ${parsed.error}`);
                            // Capturar paymentUrl del tool directamente, sin depender del texto de Gemini
                            if (fc.name === 'create_pending_booking' && parsed.paymentUrl) {
                                paymentUrl = parsed.paymentUrl;
                                pendingBookingId = parsed.pendingBookingId;
                                requiresPayment = parsed.requiresPayment !== false;
                            }
                        } catch { /* ignorar */ }
                        return { functionResponse: { name: fc.name, response: { result } } };
                    })
                );
                response = await chat.sendMessage({ message: toolResults as any });
            }
            return response;
        };

        let response = await runUntilText(lastUserMessage);
        let text = response.text ?? '';

        // ── Guardia contra confirmaciones falsas ────────────────────────────
        // El modelo a veces le dice al cliente "listo, tu turno quedó reservado" sin haber
        // llamado a create_pending_booking: no se guarda nada en la base. Si pasa, se le
        // avisa al modelo y se le da una segunda oportunidad; si insiste, no se muestra ese texto.
        const CLAIMS_BOOKED = /(qued[oó]|est[aá]|fue)\s+(reservad|confirmad|agendad|registrad)|(turno|reserva)\s+(reservad|confirmad|agendad|registrad)|te\s+(reserv[eé]|agend[eé]|confirm[eé])/i;
        let falseConfirmation = false;
        if (!paymentUrl && CLAIMS_BOOKED.test(text)) {
            falseConfirmation = true;
            console.warn('[booking/chat] Confirmación sin create_pending_booking. Texto:', text);
            response = await runUntilText(
                '[MENSAJE DEL SISTEMA, NO DEL CLIENTE] Le dijiste al cliente que el turno quedó reservado/confirmado, ' +
                'pero NO llamaste a create_pending_booking: el turno NO existe en el sistema. ' +
                'Si el cliente ya confirmó el resumen, llamá AHORA a create_pending_booking. ' +
                'Si todavía falta algún dato o su confirmación, pedíselo sin decir que el turno está reservado.'
            );
            text = response.text ?? '';
            if (!paymentUrl && CLAIMS_BOOKED.test(text)) {
                text = 'Perdón, tuve un problema y tu turno todavía NO quedó registrado. ¿Me confirmás de nuevo el día, el horario y el tratamiento así lo reservo?';
            }
        }

        if (!text.trim()) {
            text = paymentUrl
                ? (requiresPayment
                    ? '¡Tu turno quedó reservado! Tocá el botón azul de abajo para pagar la seña y confirmarlo.'
                    : '¡Tu turno quedó reservado! Tocá el botón verde de abajo para confirmarlo.')
                : 'Perdón, no pude procesar eso. ¿Me lo repetís?';
        }

        // ── Guardar la conversación ─────────────────────────────────────────
        const displayMessages = [
            ...(messages as any[]).map((m: any) => ({ role: m.role, content: String(m.content ?? '') })),
            { role: 'assistant', content: text },
        ];

        if (chatRef) {
            let contentsJson = JSON.stringify(chat.getHistory());
            // Límite de 1 MB por documento de Firestore: si se pasa, se guarda solo el texto
            if (contentsJson.length > 900_000) contentsJson = '';
            try {
                await chatRef.set({
                    clientId,
                    clientName: clientName || '',
                    messages: displayMessages,
                    contentsJson,
                    ...(toolErrors.length ? { toolErrors: FieldValue.arrayUnion(...toolErrors) } : {}),
                    ...(falseConfirmation ? { falseConfirmationCount: FieldValue.increment(1) } : {}),
                    ...(pendingBookingId ? { pendingBookingIds: FieldValue.arrayUnion(pendingBookingId) } : {}),
                    updatedAt: FieldValue.serverTimestamp(),
                    ...(stored ? {} : { createdAt: FieldValue.serverTimestamp() }),
                }, { merge: true });
            } catch (e) {
                console.error('[booking/chat] Error guardando la conversación:', e);
            }
        }

        // Historial del chat en el pendingBooking para auditoría del admin (/reservas-online)
        if (pendingBookingId) {
            await adminDb.collection('pendingBookings').doc(pendingBookingId)
                .update({ chatHistory: displayMessages, ...(validChatId ? { chatId: validChatId } : {}) })
                .catch((e: any) => console.error('[chat] Error guardando historial:', e));
        }

        return NextResponse.json({ message: text, paymentUrl, requiresPayment });
    } catch (err: any) {
        console.error('[booking/chat] Error:', err);
        return NextResponse.json({ error: 'Error al procesar el mensaje' }, { status: 500 });
    }
}
