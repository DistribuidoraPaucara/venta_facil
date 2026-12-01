import { SidebarInset } from '@/presentation/components/ui/sidebar';
import * as React from 'react';

interface AppContentProps extends React.ComponentProps<'main'> {
    variant?: 'header' | 'sidebar';
}

export function AppContent({ variant = 'header', children, ...props }: AppContentProps) {
    if (variant === 'sidebar') {
        return <SidebarInset className="overflow-y-auto" {...props}>{children}</SidebarInset>;
    }

    return (
        <main className="mx-auto flex h-full w-full px-3 py-3 sm:px-5 lg:max-w-7xl flex-1 flex-col gap-3 overflow-y-auto" {...props}>
            {children}
        </main>
    );
}
