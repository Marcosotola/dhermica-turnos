'use client';

import { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { authFetch } from '@/lib/firebase/auth';
import {
    Bot, MessageSquare, ChevronDown, ChevronUp, Loader2, User, AlertTriangle, CheckCircle2, CircleDashed,
} from 'lucide-react';

interface ChatMessage { role: 'user' | 'assistant'; content: string; }
interface BookingChatRow {
    id: string;
    clientName: string;
    messages: ChatMessage[];
    pendingBookingIds: string[];
    falseConfirmationCount: number;
    toolErrors: string[];
    createdAt: string | null;
    updatedAt: string | null;
}

type ChatFilter = 'all' | 'no_booking' | 'with_booking' | 'problems';

const formatDateTime = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Cordoba',
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
};

/** Conversaciones del asistente de reservas, terminen o no en una reserva. */
export default function BookingChatsList({ user }: { user: FirebaseUser }) {
    const [chats, setChats] = useState<BookingChatRow[]>([]);
    const [fetching, setFetching] = useState(true);
    const [error, setError] = useState(false);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<ChatFilter>('all');

    useEffect(() => {
        authFetch(user, '/api/admin/booking-chats')
            .then(r => r.json())
            .then(d => {
                if (d.error) setError(true);
                setChats(d.chats || []);
            })
            .catch(() => setError(true))
            .finally(() => setFetching(false));
    }, [user]);

    if (fetching) {
        return (
            <div className="flex justify-center py-16">
                <Loader2 className="w-8 h-8 animate-spin text-[#34baab]" />
            </div>
        );
    }

    const hasProblems = (c: BookingChatRow) => c.falseConfirmationCount > 0 || c.toolErrors.length > 0;
    const counts: Record<ChatFilter, number> = {
        all: chats.length,
        no_booking: chats.filter(c => c.pendingBookingIds.length === 0).length,
        with_booking: chats.filter(c => c.pendingBookingIds.length > 0).length,
        problems: chats.filter(hasProblems).length,
    };
    const labels: Record<ChatFilter, string> = {
        all: 'Todas',
        no_booking: 'Sin reserva',
        with_booking: 'Con reserva',
        problems: 'Con problemas',
    };
    const filtered = chats.filter(c =>
        filter === 'all' ? true
            : filter === 'no_booking' ? c.pendingBookingIds.length === 0
            : filter === 'with_booking' ? c.pendingBookingIds.length > 0
            : hasProblems(c)
    );

    return (
        <div>
            <p className="text-xs text-gray-500 mb-3">
                Se guardan desde el 30/11/2026. Antes solo quedaba la charla de las conversaciones que terminaban en reserva (pestaña Reservas).
            </p>

            <div className="flex gap-2 mb-4 flex-wrap">
                {(Object.keys(labels) as ChatFilter[]).map(f => (
                    <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                            filter === f ? 'bg-[#34baab] text-white' : 'bg-white text-gray-500 border border-gray-200'
                        }`}
                    >
                        {labels[f]} ({counts[f]})
                    </button>
                ))}
            </div>

            {error ? (
                <div className="bg-white rounded-2xl p-10 text-center shadow-sm border border-gray-100">
                    <p className="text-red-500 font-bold">No se pudieron cargar las conversaciones</p>
                </div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-2xl p-10 text-center shadow-sm border border-gray-100">
                    <MessageSquare className="w-10 h-10 text-gray-200 mx-auto mb-3" />
                    <p className="text-gray-400 font-bold">No hay conversaciones</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filtered.map(c => {
                        const isExpanded = expandedId === c.id;
                        const lastUser = [...c.messages].reverse().find(m => m.role === 'user');
                        const booked = c.pendingBookingIds.length > 0;

                        return (
                            <div key={c.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setExpandedId(isExpanded ? null : c.id)}
                                    className="w-full p-4 flex items-start justify-between gap-3 text-left"
                                >
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-10 h-10 bg-[#34baab]/10 rounded-xl flex items-center justify-center shrink-0">
                                            <User className="w-5 h-5 text-[#34baab]" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="font-bold text-gray-900 text-sm">{c.clientName || 'Sin nombre'}</p>
                                            <p className="text-xs text-gray-500 truncate">
                                                {lastUser ? `“${lastUser.content}”` : '—'}
                                            </p>
                                            <p className="text-[10px] text-gray-400 mt-0.5">
                                                {formatDateTime(c.updatedAt)} · {c.messages.length} mensajes
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                                        {booked ? (
                                            <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-green-100 text-green-700">
                                                <CheckCircle2 className="w-3 h-3" /> Con reserva
                                            </span>
                                        ) : (
                                            <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-gray-100 text-gray-500">
                                                <CircleDashed className="w-3 h-3" /> Sin reserva
                                            </span>
                                        )}
                                        {hasProblems(c) && (
                                            <span className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-red-100 text-red-600">
                                                <AlertTriangle className="w-3 h-3" /> Revisar
                                            </span>
                                        )}
                                        {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
                                    </div>
                                </button>

                                {isExpanded && (
                                    <div className="border-t border-gray-100 bg-gray-50/50 p-4 space-y-2">
                                        {hasProblems(c) && (
                                            <div className="bg-red-50 border border-red-100 rounded-xl p-3 mb-2 text-xs text-red-700 space-y-1">
                                                {c.falseConfirmationCount > 0 && (
                                                    <p className="font-bold">
                                                        El asistente intentó confirmar sin guardar el turno {c.falseConfirmationCount} {c.falseConfirmationCount === 1 ? 'vez' : 'veces'} (el sistema lo frenó).
                                                    </p>
                                                )}
                                                {c.toolErrors.map((e, i) => <p key={i}>• {e}</p>)}
                                            </div>
                                        )}
                                        <div className="max-h-[28rem] overflow-y-auto space-y-2">
                                            {c.messages.map((msg, i) => (
                                                <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                                    {msg.role === 'assistant' && (
                                                        <div className="w-6 h-6 rounded-full bg-[#34baab]/10 flex items-center justify-center mr-1.5 mt-1 shrink-0">
                                                            <Bot className="w-3.5 h-3.5 text-[#34baab]" />
                                                        </div>
                                                    )}
                                                    <div className={`max-w-[80%] px-3 py-2 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                                                        msg.role === 'user'
                                                            ? 'bg-[#34baab] text-white rounded-br-sm'
                                                            : 'bg-white text-gray-700 shadow-sm border border-gray-100 rounded-bl-sm'
                                                    }`}>
                                                        {msg.content}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
