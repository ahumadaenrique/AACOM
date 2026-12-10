import { prisma } from "@/lib/prisma"
import { auth } from "@/auth"
import ClientHome from "./ClientHome"
import { headers } from "next/headers"
import { Sparkles } from "lucide-react"
import { CorporateEmailUpsellBanner } from "@/components/corporate-email/CorporateEmailUpsellBanner"
import { getOrRefreshDomainSuggestions } from "@/app/(dashboard)/correos-corporativos/actions"
import { buildAgentEmailLocalPart } from "@/lib/corporate-email/provider"

export default async function HomePage() {
    const session = await auth();
    const headersList = headers();
    let agency = null;
    if (session?.user?.agencyId) {
        agency = await prisma.agency.findUnique({ where: { id: session.user.agencyId } });
    }
    if (!agency) {
        const slug = headersList.get('x-agency-slug') || process.env.NEXT_PUBLIC_DEFAULT_AGENCY_SLUG || 'aacom';
        agency = await prisma.agency.findUnique({ where: { slug } });
    }
    if (!agency) {
        agency = await prisma.agency.findUnique({ where: { slug: process.env.NEXT_PUBLIC_DEFAULT_AGENCY_SLUG || 'aacom' } });
    }
    const agencyName = agency?.name || "SYSGPYA";
    let isBirthday = false;
    let currentUser = null;

    if (session?.user?.email) {
        currentUser = await prisma.user.findUnique({
            where: { email: session.user.email.toLowerCase() },
            select: {
                name: true,
                image: true,
                birthDate: true,
                role: true
            }
        });

        if (currentUser?.role === 'SELLER') {
            const { redirect } = await import("next/navigation");
            redirect("/vendedor");
        }

        if (currentUser?.birthDate) {
            // Calculate Mexico City date YYYY-MM-DD
            const cdmxTodayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
            const [_, todayMonth, todayDay] = cdmxTodayStr.split('-').map(Number); // month is 1-indexed

            const bDate = new Date(currentUser.birthDate);
            // We use getUTCDate/getUTCMonth to avoid local server timezone offsets when parsing database timestamps
            const bMonth = bDate.getUTCMonth() + 1; // 1-indexed
            const bDay = bDate.getUTCDate();

            if (bMonth === todayMonth && bDay === todayDay) {
                isBirthday = true;
            }
        }
    }

    const defaultAgencySlug = process.env.NEXT_PUBLIC_DEFAULT_AGENCY_SLUG || 'aacom';
    const isDefaultAgency = agency?.slug === defaultAgencySlug;

    const [announcements, activeUsers] = await Promise.all([
        prisma.content.findMany({
            where: {
                type: 'HOME_AD',
                active: true,
                OR: isDefaultAgency 
                    ? [ { agencyId: agency?.id || undefined }, { agencyId: null } ]
                    : [ { agencyId: agency?.id || undefined } ]
            },
            orderBy: [
                { order: 'asc' },
                { createdAt: 'desc' }
            ]
        }),
        prisma.user.findMany({
            where: {
                active: true,
                birthDate: { not: null },
                OR: isDefaultAgency 
                    ? [ { agencyId: agency?.id || undefined }, { agencyId: null } ]
                    : [ { agencyId: agency?.id || undefined } ]
            },
            select: {
                id: true,
                name: true,
                image: true,
                birthDate: true
            }
        })
    ]);

    const cdmxTodayStrForBday = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    const [todayYear, todayMonthRaw, todayDayRaw] = cdmxTodayStrForBday.split('-').map(Number);
    const todayForBday = new Date(todayYear, todayMonthRaw - 1, todayDayRaw);
    
    const todayBirthdays: any[] = [];
    const upcomingBirthdays: any[] = [];

    activeUsers.forEach(u => {
        if (!u.birthDate) return;
        const bDate = new Date(u.birthDate);
        const bMonth = bDate.getUTCMonth();
        const bDay = bDate.getUTCDate();
        
        if (bMonth === todayMonthRaw - 1 && bDay === todayDayRaw) {
            todayBirthdays.push({ id: u.id, name: u.name, image: u.image, birthDate: u.birthDate.toISOString() });
        } else {
            let nextBday = new Date(todayYear, bMonth, bDay);
            if (nextBday < todayForBday) {
                nextBday = new Date(todayYear + 1, bMonth, bDay);
            }
            const diffTime = nextBday.getTime() - todayForBday.getTime();
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            if (diffDays > 0 && diffDays <= 30) {
                upcomingBirthdays.push({
                    id: u.id,
                    name: u.name,
                    image: u.image,
                    birthDate: u.birthDate.toISOString(),
                    daysUntil: diffDays,
                    nextBirthday: nextBday.toISOString()
                });
            }
        }
    });

    upcomingBirthdays.sort((a, b) => a.daysUntil - b.daysUntil);

    const isAdminOrSuperAdmin = currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPER_ADMIN';
    const allowCorporateEmailModule = agency?.allowCorporateEmailModule ?? (agency?.id === 'aacom' || agency?.slug === 'aacom');
    let corporateEmailUpsellData: {
        primaryDomain: string;
        domainSuggestions: any[];
        sampleAgentEmails: any[];
    } | null = null;

    if (isAdminOrSuperAdmin && allowCorporateEmailModule && agency?.id) {
        const existingEmailSub = await prisma.agencyEmailSubscription.findUnique({
            where: { agencyId: agency.id }
        });
        if (!existingEmailSub) {
            const [suggestions, agencyAgents] = await Promise.all([
                getOrRefreshDomainSuggestions(agency.id),
                prisma.user.findMany({
                    where: { agencyId: agency.id, active: true, role: { in: ['AGENTE', 'ADMIN'] } },
                    select: { id: true, name: true, email: true },
                    take: 2,
                    orderBy: { createdAt: 'asc' }
                })
            ]);
            const primaryDomain = suggestions[0]?.suggestedDomain || `${(agency.slug || 'mipromotoria').replace(/[^a-z0-9]/g, '')}seguros.com`;
            const sampleAgentEmails = agencyAgents.length > 0
                ? agencyAgents.map(a => ({
                    userId: a.id,
                    name: a.name || 'Agente',
                    emailPreview: `${buildAgentEmailLocalPart(a.name || a.email)}@${primaryDomain}`
                }))
                : [
                    { userId: 's1', name: 'Carlos Ramírez', emailPreview: `carlos.ramirez@${primaryDomain}` },
                    { userId: 's2', name: 'Laura Méndez', emailPreview: `laura.mendez@${primaryDomain}` }
                ];
            corporateEmailUpsellData = {
                primaryDomain,
                domainSuggestions: suggestions,
                sampleAgentEmails
            };
        }
    }

    return (
        <div className="flex flex-col gap-8 w-full max-w-6xl mx-auto py-4 animate-in fade-in duration-300">
            {corporateEmailUpsellData && agency && (
                <CorporateEmailUpsellBanner
                    agencyId={agency.id}
                    agencyName={agency.name}
                    primaryDomain={corporateEmailUpsellData.primaryDomain}
                    domainSuggestions={corporateEmailUpsellData.domainSuggestions}
                    sampleAgentEmails={corporateEmailUpsellData.sampleAgentEmails}
                    isSuperAdmin={currentUser?.role === 'SUPER_ADMIN'}
                    compact
                />
            )}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800/60">
                <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                        <h1 className="text-3xl font-black tracking-tight text-slate-800 dark:text-slate-100">Inicio</h1>
                        <span className="h-2.5 w-2.5 rounded-full bg-teal-500 animate-pulse" />
                    </div>
                    <p className="text-sm text-muted-foreground font-medium">Bienvenido a SYSGPYA (Sistema de gestión de promotorías y agencias).</p>
                </div>
                
                <div className="self-start sm:self-center">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/40 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 shadow-2xs">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                        <span className="font-semibold text-indigo-900 dark:text-indigo-200">Google Gemini</span>
                    </div>
                </div>
            </div>

            <ClientHome 
                announcements={announcements} 
                isBirthday={isBirthday} 
                currentUser={currentUser ? { name: currentUser.name, image: currentUser.image } : null} 
                agencyName={agencyName}
                isAdmin={currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPER_ADMIN'}
                todayBirthdays={todayBirthdays}
                upcomingBirthdays={upcomingBirthdays}
            />
        </div>
    )
}
