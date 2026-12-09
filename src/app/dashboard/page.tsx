'use client';

import { useAuth } from '@/lib/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
    LayoutDashboard,
    Calendar,
    CalendarPlus,
    Bot,
    Users,
    User as UserIcon,
    Settings,
    ClipboardList,
    Clock,
    CalendarCheck,
    CalendarX,
    BookOpen,
    Briefcase,
    Truck,
    Sparkles,
    Tag,
    ChevronDown,
    ChevronUp,
    Plus,
    ShoppingBag,
    Bell,
    BellOff,
    CheckCircle2,
    MapPin,
    DollarSign,
    Zap,
    TrendingDown,
    Heart,
    Gift,
    Megaphone
} from 'lucide-react';

import Link from 'next/link';
import { AUTOTURNO_ACTIVO, pedirTurnoWhatsappUrl } from '@/lib/constants/contact';
import { Appointment } from '@/lib/types/appointment';
import { EditProfileModal } from '@/components/dashboard/EditProfileModal';
import { Toaster, toast } from 'sonner';
import { getAppointmentsByClientId, getAppointmentsByProfessionalId } from '@/lib/firebase/appointments';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { ProfileSection } from '@/components/dashboard/ProfileSection';
import { OrphanAlertBanner } from '@/components/dashboard/OrphanAlertBanner';
import { DepositReceiptsBanner } from '@/components/dashboard/DepositReceiptsBanner';
import { ClientCancellationsBanner } from '@/components/dashboard/ClientCancellationsBanner';
import { NotificationPermissionModal } from '@/components/pwa/NotificationPermissionModal';

export default function DashboardPage() {
    const { user, profile, loading } = useAuth();
    const router = useRouter();
    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [historyLoading, setHistoryLoading] = useState(true);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isProfileCollapsed, setIsProfileCollapsed] = useState(true);
    const { token, permission, requestPermission } = useNotifications();

    useEffect(() => {
        const fetchHistory = async () => {
            if (!user || !profile) return; // Stop here if no profile

            setHistoryLoading(true);
            try {
                let data: Appointment[] = [];
                if (profile.role === 'client' || profile.role === 'cliente-prueba' || profile.role === 'promotor') {
                    // Fetch by ID (registered) and Name (legacy)
                    data = await getAppointmentsByClientId(user.uid, profile.fullName);
                } else if (profile.role === 'professional') {
                    // profile.uid (no user.uid): en "ver como profesional" es el uid del profesional
                    data = await getAppointmentsByProfessionalId(profile.uid);
                }
                setAppointments(data);
            } catch (error) {
                console.error('Error fetching history:', error);
            } finally {
                setHistoryLoading(false);
            }
        };

        if (!loading && user && profile) {
            fetchHistory();
        }
    }, [user, profile, loading]);


    useEffect(() => {
        if (!loading && !user) {
            router.push('/');
        }
        // Redirect secretary directly to their panel
        if (!loading && user && profile?.role === 'secretary') {
            router.push('/secretaria');
        }
    }, [user, profile, loading, router]);

    // Force profile completion if user exists but profile doesn't
    if (!loading && user && !profile) {
        return (
            <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
                <div className="text-center max-w-md">
                    <UserIcon className="w-16 h-16 text-[#34baab] mx-auto mb-4" />
                    <h1 className="text-2xl font-bold text-gray-900 mb-2">¡Casi terminamos!</h1>
                    <p className="text-gray-600 mb-8">
                        Necesitamos algunos datos adicionales para completar tu registro y asegurar la mejor atención.
                    </p>
                    <EditProfileModal
                        isOpen={true}
                        onClose={() => { }} // No-op, can't close
                        user={{
                            uid: user.uid,
                            email: user.email || '',
                            fullName: user.displayName || '',
                            phone: user.phoneNumber || '',
                            birthDate: '',
                            hasTattoos: false,
                            isPregnant: false,
                            sex: 'female',
                            relevantMedicalInfo: '',
                            role: 'client',
                            createdAt: new Date(),
                            updatedAt: new Date()
                        }}
                        onUpdate={() => window.location.reload()}
                        isNewUser={true}
                    />
                </div>
            </div>
        );
    }

    if (loading || profile?.role === 'secretary') {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#34baab]"></div>
            </div>
        );
    }

    const role: import('@/lib/types/user').UserRole = profile?.role ?? 'client';


    const calculateAge = (birthDate: string) => {
        if (!birthDate) return 'N/A';
        const today = new Date();
        const birth = new Date(birthDate);
        let age = today.getFullYear() - birth.getFullYear();
        const monthDiff = today.getMonth() - birth.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
            age--;
        }
        return age;
    };

    return (
        <div className="min-h-screen bg-gray-50 pb-24">
            <Toaster position="top-center" richColors />
            <NotificationPermissionModal />
            <div className="container mx-auto px-4 py-8">
                {/* Header Section */}
                <Link href="/about" className="block bg-[#484450] rounded-3xl p-8 mb-8 shadow-lg text-white hover:bg-[#524d5c] transition-colors group">
                    <div className="flex items-center gap-4">
                        <div className="w-16 h-16 bg-[#34baab] rounded-2xl flex items-center justify-center shadow-inner group-hover:scale-105 transition-transform">
                            <UserIcon className="w-10 h-10 text-white" />
                        </div>
                        <div className="flex flex-col md:flex-row md:items-baseline md:gap-4">
                            <h1 className="text-5xl md:text-6xl font-normal leading-tight pl-4 text-[#34baab]" style={{ fontFamily: "var(--font-amsterdam), sans-serif" }}>
                                Dhermica
                            </h1>
                            <p className="text-gray-100 font-medium opacity-90 text-lg mt-4 md:mt-0 pl-4 md:pl-0">
                                {profile?.fullName || 'Usuario'}
                            </p>
                        </div>

                    </div>
                </Link>

                {role === 'admin' && <ClientCancellationsBanner />}
                {role === 'admin' && <DepositReceiptsBanner />}
                {(role === 'admin' || role === 'professional') && <OrphanAlertBanner />}

                <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                    {/* Common Card: My Profile */}
                    {/* Common Card: My Profile */}
                    <ProfileSection
                        profile={profile}
                        onEditClick={() => setIsEditModalOpen(true)}
                    />


                    {AUTOTURNO_ACTIVO ? (
                        <Link href="/reservar" className="flex flex-col items-center justify-center bg-[#34baab] p-6 rounded-3xl shadow-sm hover:shadow-md hover:bg-[#2aa89a] transition-all group">
                            <CalendarPlus className="w-10 h-10 text-white mb-4 group-hover:scale-110 transition-transform" />
                            <span className="text-xl font-bold text-white text-center">Reservar Cita</span>
                            <p className="hidden md:block text-white/80 text-sm mt-2 text-center">Reservá tu próximo turno.</p>
                        </Link>
                    ) : (
                        <a href={pedirTurnoWhatsappUrl()} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center bg-[#34baab] p-6 rounded-3xl shadow-sm hover:shadow-md hover:bg-[#2aa89a] transition-all group">
                            <CalendarPlus className="w-10 h-10 text-white mb-4 group-hover:scale-110 transition-transform" />
                            <span className="text-xl font-bold text-white text-center">Pedir Turno</span>
                            <p className="hidden md:block text-white/80 text-sm mt-2 text-center">Escribinos por WhatsApp y te damos turno.</p>
                        </a>
                    )}

                    {/* Role Based Buttons */}
                    {role === 'admin' && (
                        <>
                            <Link href="/turnos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Calendar className="w-10 h-10 text-[#34baab] mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Turnos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ver, crear y cancelar turnos.</p>
                            </Link>

                            <Link href="/finanzas" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <DollarSign className="w-10 h-10 text-emerald-600 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Finanzas</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Balance e ingresos.</p>
                            </Link>

                            <Link href="/agenda" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <BookOpen className="w-10 h-10 text-violet-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Fichas</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Consultar fichas e historial.</p>
                            </Link>

                            <Link href="/promociones" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Tag className="w-10 h-10 text-pink-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Promos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar ofertas especiales.</p>
                            </Link>

                            <Link href="/redes" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Megaphone className="w-10 h-10 text-[#34baab] mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Redes</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Publicar en Instagram y Facebook.</p>
                            </Link>

                            <Link href="/tratamientos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Sparkles className="w-10 h-10 text-purple-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Servicios</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar servicios y precios.</p>
                            </Link>

                            <Link href="/productos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <ShoppingBag className="w-10 h-10 text-fuchsia-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Productos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar stock y catálogo.</p>
                            </Link>

                            <Link href="/usuarios" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Settings className="w-10 h-10 text-slate-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Usuarios</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Asignar roles y ver clientes.</p>
                            </Link>

                            <Link href="/profesionales" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Briefcase className="w-10 h-10 text-indigo-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Profesionales</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar profesionales.</p>
                            </Link>

                            <Link href="/alquileres" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Truck className="w-10 h-10 text-orange-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Alquiler</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar alquileres.</p>
                            </Link>

                            <Link href="/secretaria/notificaciones" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Bell className="w-10 h-10 text-amber-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Avisos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Enviar notificaciones push.</p>
                            </Link>

                            <Link href="/comunidad" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Users className="w-10 h-10 text-sky-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Comunidad</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Resultados e inspiración.</p>
                            </Link>

                            <Link href="/impacto" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Heart className="w-10 h-10 text-rose-500 mb-4 group-hover:scale-110 transition-transform fill-rose-500/10" />
                                <span className="text-xl font-bold text-gray-900 text-center">Impacto</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Misiones y ayuda social.</p>
                            </Link>


                            <Link href="/aparatos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Zap className="w-10 h-10 text-cyan-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Aparatos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Sesiones de aparatología.</p>
                            </Link>

                            <Link href="/egresos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <TrendingDown className="w-10 h-10 text-red-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Egresos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Registro de gastos del local.</p>
                            </Link>

                            <Link href="/gift-cards" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Gift className="w-10 h-10 text-teal-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Gift Cards</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Gestionar tarjetas de regalo.</p>
                            </Link>

                            <Link href="/reservas-online" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Bot className="w-10 h-10 text-[#34baab] mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Reservas IA</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Reservas y chats del asistente.</p>
                            </Link>
                        </>
                    )}

                    {role === 'professional' && (
                        <>
                            <Link href="/profesional" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Calendar className="w-10 h-10 text-violet-600 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Turnos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ver y gestionar tus citas.</p>
                            </Link>

                            <Link href="/finanzas" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <DollarSign className="w-10 h-10 text-emerald-600 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Mis Finanzas</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ganancias y comisiones.</p>
                            </Link>

                            <Link href="/agenda" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <BookOpen className="w-10 h-10 text-violet-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Fichas</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Consultar fichas e historial.</p>
                            </Link>

                            <Link href="/aparatos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Zap className="w-10 h-10 text-cyan-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Aparatos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ver mis sesiones de aparatos.</p>
                            </Link>

                            <Link href="/redes" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Megaphone className="w-10 h-10 text-[#34baab] mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Redes</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Publicar en Instagram y Facebook.</p>
                            </Link>
                        </>
                    )}


                    {/* Client & Promotor Specific Flow */}
                    {(role === 'client' || role === 'cliente-prueba' || role === 'promotor') && (
                        <>
                            <Link href="/mis-turnos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Calendar className="w-10 h-10 text-[#34baab] mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Turnos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Mis turnos programados.</p>
                            </Link>

                            <Link href="/tratamientos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Sparkles className="w-10 h-10 text-purple-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Servicios</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ver tratamientos disponibles.</p>
                            </Link>

                            <Link href="/productos" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <ShoppingBag className="w-10 h-10 text-orange-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Productos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Catálogo para el hogar.</p>
                            </Link>

                            <Link href="/promociones" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Tag className="w-10 h-10 text-pink-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Promos</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Ofertas y paquetes especiales.</p>
                            </Link>

                            <Link href="/comunidad" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Users className="w-10 h-10 text-sky-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Comunidad</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Resultados e inspiración.</p>
                            </Link>

                            <Link href="/impacto" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <Heart className="w-10 h-10 text-rose-500 mb-4 group-hover:scale-110 transition-transform fill-rose-500/10" />
                                <span className="text-xl font-bold text-gray-900 text-center">Impacto</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Misiones y ayuda social.</p>
                            </Link>

                            <Link href="/ubicacion" className="flex flex-col items-center justify-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 hover:shadow-md transition-all group">
                                <MapPin className="w-10 h-10 text-green-500 mb-4 group-hover:scale-110 transition-transform" />
                                <span className="text-xl font-bold text-gray-900 text-center">Ubicación</span>
                                <p className="hidden md:block text-gray-500 text-sm mt-2 text-center">Dirección y mapa del salón.</p>
                            </Link>
                        </>
                    )}
                </div>


            </div>

            {profile && (
                <EditProfileModal
                    isOpen={isEditModalOpen}
                    onClose={() => setIsEditModalOpen(false)}
                    user={profile}
                    onUpdate={() => window.location.reload()}
                />
            )}
        </div>
    );
}
