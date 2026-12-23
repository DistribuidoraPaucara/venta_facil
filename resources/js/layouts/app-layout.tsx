'use client';

import { useEffect } from 'react';
import AppLayoutTemplate from '@/layouts/app/app-sidebar-layout';
import { useWebSocketContext } from '@/application/contexts/WebSocketContext';
import { useAuth } from '@/application/hooks/use-auth';
import { type BreadcrumbItem } from '@/types';
import { type ReactNode } from 'react';
import { Toaster } from 'react-hot-toast';

interface AppLayoutProps {
    children: ReactNode;
    breadcrumbs?: BreadcrumbItem[];
    /** Permite ocultar menú lateral y header (arranca oculto; la elección se recuerda) */
    modoEnfoque?: boolean;
}

/**
 * Componente interno que usa el WebSocketContext
 * Debe estar dentro del WebSocketProvider
 */
function AppLayoutContent({ children, breadcrumbs, modoEnfoque, ...props }: AppLayoutProps) {
    const { user } = useAuth();
    const { isConnected, error } = useWebSocketContext();

    // Logging de estado de conexión
    useEffect(() => {
        if (error && user) {
            console.error(`❌ Error de conexión WebSocket: ${error}`);
        }
    }, [isConnected, error, user]);

    return (
        <AppLayoutTemplate breadcrumbs={breadcrumbs} modoEnfoque={modoEnfoque} {...props}>
            {children}
            {/* React Hot Toast Container */}
            <Toaster
                position="top-right"
                reverseOrder={false}
                gutter={8}
                containerClassName=""
                containerStyle={{}}
                toastOptions={{
                    // Define default options
                    className: '',
                    duration: 4000,
                    style: {
                        background: '#0f172a',
                        color: '#f8fafc',
                        fontSize: '13px',
                        borderRadius: '8px',
                    },
                    // Default options for specific types
                    success: {
                        duration: 3000,
                        style: {
                            background: '#065f46',
                        },
                    },
                    error: {
                        duration: 5000,
                        style: {
                            background: '#9f1239',
                        },
                    },
                }}
            />
        </AppLayoutTemplate>
    );
}

/**
 * Layout principal
 * El WebSocketProvider está en app.tsx (punto de entrada global)
 */
export default function AppLayout({ children, breadcrumbs, modoEnfoque, ...props }: AppLayoutProps) {
    return (
        <AppLayoutContent breadcrumbs={breadcrumbs} modoEnfoque={modoEnfoque} {...props}>
            {children}
        </AppLayoutContent>
    );
}
