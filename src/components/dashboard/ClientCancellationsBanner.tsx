'use client';

import { useEffect, useState } from 'react';
import { CalendarX, Check, Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/contexts/AuthContext';
import {
    ClientCancellation,
    markClientCancellationSeen,
    subscribePendingClientCancellations,
} from '@/lib/firebase/clientCancellations';
import { formatPhone } from '@/lib/utils/phone';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const plata = (n: number) => '$ ' + Number(n || 0).toLocaleString('es-AR');

function fechaTurno(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    if (!y || !m || !d) return ymd;
    const dia = DIAS[new Date(y, m - 1, d).getDay()];
    return `${dia} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

function cuandoCancelo(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const hoy = new Date();
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === hoy.toDateString()) return `hoy a las ${hora}`;
    return `el ${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} a las ${hora}`;
}

function textoSena(c: ClientCancellation): string | null {
    if (c.deposit.action === 'retain') return `Seña de ${plata(c.deposit.amount)}: quedó como crédito a su favor.`;
    if (c.deposit.action === 'forfeit') return `Seña de ${plata(c.deposit.amount)}: la perdió (canceló fuera de plazo).`;
    return null;
}

/**
 * Aviso del panel principal: clientes que cancelaron su turno desde "Mis turnos". Así la
 * secretaria se entera enseguida y puede ofrecer el horario. Sigue apareciendo hasta tocar "Visto".
 */
export function ClientCancellationsBanner() {
    const { user, profile } = useAuth();
    const [items, setItems] = useState<ClientCancellation[]>([]);
    const [saving, setSaving] = useState<string | null>(null);

    useEffect(() => {
        return subscribePendingClientCancellations(setItems, error =>
            console.error('[ClientCancellations] Error al leer cancelaciones:', error)
        );
    }, []);

    if (items.length === 0) return null;

    const handleSeen = async (id: string) => {
        if (!user) return;
        setSaving(id);
        try {
            await markClientCancellationSeen(id, { uid: user.uid, name: profile?.fullName || '' });
        } catch (error) {
            console.error('[ClientCancellations] Error al marcar como visto:', error);
            toast.error('No se pudo marcar como visto. Intentá de nuevo.');
        } finally {
            setSaving(null);
        }
    };

    return (
        <div className="mb-6 animate-in fade-in slide-in-from-top duration-500">
            <div className="bg-red-50 border border-red-200 rounded-3xl p-5 md:p-6 shadow-sm">
                <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-red-100 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                        <CalendarX className="w-6 h-6 text-red-600" />
                    </div>
                    <div>
                        <h3 className="text-lg font-black text-red-900 leading-tight uppercase tracking-tight">
                            {items.length === 1 ? 'Un cliente canceló su turno' : `${items.length} clientes cancelaron su turno`}
                        </h3>
                        <p className="text-sm text-red-800 mt-1 font-medium opacity-80">
                            Cancelaron desde la app. El horario quedó libre.
                        </p>
                    </div>
                </div>

                <div className="mt-5 space-y-3">
                    {items.map(c => {
                        const sena = textoSena(c);
                        const tel = c.clientPhone ? formatPhone(c.clientPhone).replace(/\D/g, '') : '';
                        return (
                            <div
                                key={c.id}
                                className="bg-white border border-red-100 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                            >
                                <div className="min-w-0 text-sm text-gray-700 space-y-0.5">
                                    <p className="font-bold text-gray-900">
                                        {c.clientName || 'Cliente'} · {c.treatment}
                                    </p>
                                    <p>
                                        Turno del <strong>{fechaTurno(c.date)}</strong> a las <strong>{c.time} hs</strong>
                                        {c.professionalName && <> con {c.professionalName}</>}
                                    </p>
                                    {sena && <p className="text-xs text-gray-500">{sena}</p>}
                                    <p className="text-[11px] text-gray-400">Canceló {cuandoCancelo(c.cancelledAt)}</p>
                                </div>
                                <div className="flex gap-2 shrink-0">
                                    {tel && (
                                        <a
                                            href={`https://wa.me/${tel}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors"
                                        >
                                            <MessageCircle className="w-4 h-4" /> WhatsApp
                                        </a>
                                    )}
                                    <button
                                        onClick={() => handleSeen(c.id)}
                                        disabled={saving === c.id}
                                        className="bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors"
                                    >
                                        {saving === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                        Visto
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
