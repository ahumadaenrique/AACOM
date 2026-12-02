import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function parseBanxicoFechaToYmd(fecha: string | undefined): string | null {
    if (!fecha) return null;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fecha.trim());
    if (!m) return null;
    return `${m[3]}-${m[2]}-${m[1]}`;
}

function pickLatestDatoOnOrBefore(
    datos: Array<{ fecha?: string; dato?: string }> | undefined,
    maxYmd: string
): { fecha: string; ymd: string; value: number } | null {
    if (!Array.isArray(datos)) return null;
    let best: { fecha: string; ymd: string; value: number } | null = null;
    for (const item of datos) {
        const ymd = parseBanxicoFechaToYmd(item?.fecha);
        if (!ymd || ymd > maxYmd) continue;
        const val = parseFloat(String(item?.dato ?? '').replace(/,/g, ''));
        if (!Number.isFinite(val)) continue;
        if (!best || ymd > best.ymd) {
            best = { fecha: String(item.fecha).trim(), ymd, value: val };
        }
    }
    return best;
}

export async function GET(request: Request) {
    // Vercel Cron Authentication
    const authHeader = request.headers.get('authorization');

    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        if (process.env.NODE_ENV === 'production') {
            return new Response('Unauthorized', { status: 401 });
        }
    }

    const token = process.env.BANXICO_TOKEN;
    if (!token) {
        return NextResponse.json({ success: false, error: "Falta configurar BANXICO_TOKEN en las variables de entorno" }, { status: 500 });
    }

    try {
        // Compute today's date in CDMX + 3-day lookback window so UDI never picks pre-published future dates
        const todayCdmx = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
        const lookbackDate = new Date(`${todayCdmx}T12:00:00Z`);
        lookbackDate.setUTCDate(lookbackDate.getUTCDate() - 3);
        const startCdmx = lookbackDate.toISOString().slice(0, 10);

        const udiUrl = `https://www.banxico.org.mx/SieAPIRest/service/v1/series/SP68257/datos/${startCdmx}/${todayCdmx}`;
        const fxUrl = `https://www.banxico.org.mx/SieAPIRest/service/v1/series/SF43718,SF46410,SF46407/datos/oportuno`;

        const [udiRes, fxRes] = await Promise.all([
            fetch(udiUrl, { headers: { 'Bmx-Token': token }, next: { revalidate: 0 } }),
            fetch(fxUrl, { headers: { 'Bmx-Token': token }, next: { revalidate: 0 } }),
        ]);

        if (!udiRes.ok) {
            throw new Error(`API Banxico (UDI) respondió con status: ${udiRes.status}`);
        }
        if (!fxRes.ok) {
            throw new Error(`API Banxico (Divisas) respondió con status: ${fxRes.status}`);
        }

        const [udiData, fxData] = await Promise.all([udiRes.json(), fxRes.json()]);
        const udiSeries = udiData.bmx?.series?.[0];
        const fxSeriesList = fxData.bmx?.series;

        if (!udiSeries || !fxSeriesList || !Array.isArray(fxSeriesList)) {
            throw new Error("El API de Banxico no devolvió la estructura de datos esperada");
        }

        const updatedValues: Record<string, number> = {};

        const udiSelected = pickLatestDatoOnOrBefore(udiSeries.datos, todayCdmx);
        if (udiSelected) {
            await prisma.setting.upsert({
                where: { key: "udi_default" },
                update: { value: udiSelected.value.toString() },
                create: { key: "udi_default", value: udiSelected.value.toString() }
            });
            updatedValues["udi_default"] = udiSelected.value;
        }

        // Currency Series ID map
        const fxKeyMap: Record<string, string> = {
            "SF43718": "usd_default",
            "SF46410": "eur_default",
            "SF46407": "gbp_default"
        };

        for (const series of fxSeriesList) {
            const key = fxKeyMap[series.idSerie];
            if (!key) continue;

            const latestData = series.datos?.[0];
            if (latestData && latestData.dato) {
                const val = parseFloat(String(latestData.dato).replace(/,/g, ''));
                if (Number.isFinite(val)) {
                    await prisma.setting.upsert({
                        where: { key },
                        update: { value: val.toString() },
                        create: { key, value: val.toString() }
                    });
                    updatedValues[key] = val;
                }
            }
        }
        
        return NextResponse.json({ 
            success: true, 
            message: "Valores financieros actualizados correctamente desde Banxico", 
            dateCdmx: todayCdmx,
            udiDate: udiSelected?.fecha || null,
            values: updatedValues 
        });
    } catch (error: any) {
        console.error("Error en CRON update-indicators:", error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}
