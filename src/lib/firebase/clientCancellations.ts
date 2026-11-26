import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from './config';

const COLLECTION = 'clientCancellations';

/**
 * Un cliente canceló su turno desde "Mis turnos". Lo guarda el servidor (/api/avisos) y se
 * muestra en el panel de la secretaria y del admin hasta que alguien toca "Visto".
 */
export interface ClientCancellation {
    id: string;
    appointmentId: string;
    clientId: string | null;
    clientName: string;
    clientPhone: string | null;
    treatment: string;
    date: string; // YYYY-MM-DD
    time: string; // HH:mm
    professionalId: string | null;
    professionalName: string;
    deposit: { action: 'retain' | 'forfeit' | 'none'; amount: number };
    status: 'pending' | 'seen';
    cancelledAt: string; // ISO
    seenBy?: { uid: string; name: string };
    seenAt?: string;
}

/** Escucha en vivo las cancelaciones de clientes que nadie marcó como vistas. */
export function subscribePendingClientCancellations(
    onChange: (items: ClientCancellation[]) => void,
    onError?: (error: Error) => void
): () => void {
    const q = query(collection(db, COLLECTION), where('status', '==', 'pending'));
    return onSnapshot(
        q,
        snap => {
            const items = snap.docs
                .map(d => ({ id: d.id, ...d.data() }) as ClientCancellation)
                .sort((a, b) => a.cancelledAt.localeCompare(b.cancelledAt));
            onChange(items);
        },
        error => onError?.(error)
    );
}

export async function markClientCancellationSeen(id: string, by: { uid: string; name: string }): Promise<void> {
    await updateDoc(doc(db, COLLECTION, id), {
        status: 'seen',
        seenBy: by,
        seenAt: new Date().toISOString(),
    });
}
