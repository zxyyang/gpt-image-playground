import HomePage from './client-page';

export type { HistoryMetadata } from './client-page';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function Page() {
    return <HomePage />;
}
