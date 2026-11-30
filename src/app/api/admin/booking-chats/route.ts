import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { requireRole } from '@/lib/firebase/serverAuth';

const ALLOWED_ROLES = ['admin', 'secretary'];

/**
 * Conversaciones del asistente de reservas (bookingChats), terminen o no en reserva.
 * No devuelve contentsJson (historial interno de Gemini): solo lo que vio el cliente
 * y los indicadores para detectar problemas.
 */
export async function GET(req: NextRequest) {
    const authed = await requireRole(req, ALLOWED_ROLES);
    if (!authed) {
        return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    try {
        const snap = await adminDb
            .collection('bookingChats')
            .orderBy('updatedAt', 'desc')
            .limit(100)
            .get();

        const chats = snap.docs.map(d => {
            const data = d.data();
            return {
                id: d.id,
                clientId: data.clientId || '',
                clientName: data.clientName || '',
                messages: data.messages || [],
                pendingBookingIds: data.pendingBookingIds || [],
                falseConfirmationCount: data.falseConfirmationCount || 0,
                toolErrors: data.toolErrors || [],
                createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
                updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null,
            };
        });

        return NextResponse.json({ chats });
    } catch (err: any) {
        console.error('[admin/booking-chats]', err);
        return NextResponse.json({ error: 'Error al obtener conversaciones' }, { status: 500 });
    }
}
