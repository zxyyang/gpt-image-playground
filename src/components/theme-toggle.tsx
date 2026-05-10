'use client';

import { Button } from '@/components/ui/button';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import * as React from 'react';

export function ThemeToggle() {
    const { resolvedTheme, setTheme } = useTheme();
    const [mounted, setMounted] = React.useState(false);

    React.useEffect(() => {
        setMounted(true);
    }, []);

    const isDark = mounted ? resolvedTheme !== 'light' : true;

    return (
        <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className='theme-toggle-button w-full border-white/20 bg-black text-white hover:bg-white/10 hover:text-white sm:w-auto'
            aria-label={isDark ? '切换到亮色模式' : '切换到暗色模式'}>
            {isDark ? <Sun className='h-4 w-4' /> : <Moon className='h-4 w-4' />}
            {isDark ? '亮色' : '暗色'}
        </Button>
    );
}
