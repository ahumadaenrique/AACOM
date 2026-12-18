"use client"

import { useState, useEffect, useRef } from "react"
import { put } from "@vercel/blob/client"
import { 
    getLibraryData, 
    createDocumentPack, 
    deleteDocumentPack, 
    deleteGlobalDocument,
    toggleAgencyPack,
    toggleAgencyLibraryInsurer,
    setAllAgencyLibraryInsurers,
    deleteAgencyDocument,
    saveAgencyDocumentRecord,
    saveGlobalDocumentRecord,
    updateGlobalDocumentCategory,
    updateAgencyDocumentCategory
} from "../documentacion/actions"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { RefreshCw, Trash2, Upload, FileText, Plus, Folder, AlertCircle, FolderOpen, ChevronRight, Building2, BookOpen } from "lucide-react"

const CATEGORIES = ["Comercial", "Marketing", "Formatos", "Condiciones generales", "Otros"]

const ALLOWED_DOC_MIME_TYPES = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
]

function resolveAllowedMimeType(file: File): string | null {
    if (file.type && ALLOWED_DOC_MIME_TYPES.includes(file.type)) {
        return file.type
    }
    const lower = file.name.toLowerCase()
    if (lower.endsWith(".pdf")) return "application/pdf"
    if (lower.endsWith(".doc")) return "application/msword"
    if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    if (lower.endsWith(".txt")) return "text/plain"
    return null
}

export default function BibliotecaAdmin() {
    const [loading, setLoading] = useState(true)
    const [data, setData] = useState<any>(null)
    const [uploadingPackId, setUploadingPackId] = useState<string | null>(null)
    const [uploadingAgency, setUploadingAgency] = useState(false)
    const [uploadProgress, setUploadProgress] = useState<number>(0)
    
    // Categorías de subida
    const [packUploadCategory, setPackUploadCategory] = useState<{ [key: string]: string }>({})
    const [agencyUploadCategory, setAgencyUploadCategory] = useState<string>("Otros")
    
    // Formularios
    const [newPackName, setNewPackName] = useState("")
    const [newPackDesc, setNewPackDesc] = useState("")
    const [busyInsurer, setBusyInsurer] = useState<string | null>(null)

    const fileInputRef = useRef<{ [key: string]: HTMLInputElement | null }>({})
    const agencyFileRef = useRef<HTMLInputElement | null>(null)

    const loadData = async (silent: unknown = false) => {
        const isSilent = silent === true
        if (!isSilent) setLoading(true)
        const res = await getLibraryData()
        if (res.success) {
            setData(res)
        }
        if (!isSilent) setLoading(false)
    }

    const handleToggleLibraryInsurer = async (insurerName: string, checked: boolean) => {
        setBusyInsurer(insurerName)
        setData((prev: any) => {
            if (!prev) return prev
            const current: string[] = prev.enabledLibraryInsurers || []
            const next = checked
                ? Array.from(new Set([...current, insurerName]))
                : current.filter((x) => x !== insurerName)
            return { ...prev, enabledLibraryInsurers: next }
        })
        try {
            const res = await toggleAgencyLibraryInsurer(insurerName, checked)
            if (!res.success) {
                alert(res.message || "Error al actualizar compañía")
                await loadData(true)
            }
        } finally {
            setBusyInsurer(null)
        }
    }

    const handleSetAllLibraryInsurers = async (enableAll: boolean) => {
        setBusyInsurer("__ALL__")
        setData((prev: any) => {
            if (!prev) return prev
            const allNames = (prev.allLibraryInsurers || []).map((i: any) => i.name)
            return { ...prev, enabledLibraryInsurers: enableAll ? allNames : [] }
        })
        try {
            const res = await setAllAgencyLibraryInsurers(enableAll)
            if (!res.success) {
                alert(res.message || "Error al actualizar compañías")
                await loadData(true)
            }
        } finally {
            setBusyInsurer(null)
        }
    }

    useEffect(() => {
        loadData()
    }, [])

    const handleCreatePack = async () => {
        if (!newPackName.trim()) return
        const res = await createDocumentPack(newPackName, newPackDesc)
        if (res.success) {
            setNewPackName("")
            setNewPackDesc("")
            loadData()
        } else {
            alert(res.message)
        }
    }

    const handleUploadToPack = async (packId: string, files: FileList) => {
        setUploadingPackId(packId)
        
        let successCount = 0;
        const category = packUploadCategory[packId] || "Otros"
        for (let i = 0; i < files.length; i++) {
            const file = files[i]
            const mimeType = resolveAllowedMimeType(file)
            if (!mimeType) {
                alert(`Error al subir ${file.name}: Formato no permitido. Solo PDF, DOC, DOCX o TXT.`)
                continue
            }

            try {
                const tokenRes = await fetch("/api/upload/agency-doc", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        filename: file.name,
                        fileSize: file.size,
                        fileType: mimeType,
                        scope: "pack",
                        packId,
                    }),
                })
                const tokenData = await tokenRes.json().catch(() => null)
                if (!tokenRes.ok || !tokenData?.clientToken || !tokenData?.pathname) {
                    throw new Error(tokenData?.error || "No se pudo autorizar la subida a la nube.")
                }

                const blob = await put(tokenData.pathname, file, {
                    access: "public",
                    token: tokenData.clientToken,
                    contentType: mimeType,
                    multipart: file.size > 4 * 1024 * 1024,
                })

                const res = await saveGlobalDocumentRecord(
                    packId,
                    file.name,
                    blob.url,
                    file.size,
                    mimeType,
                    category
                )
                if (res?.success) {
                    successCount++;
                } else {
                    alert(`Error al guardar ${file.name}: ${res?.message || "Respuesta inesperada del servidor"}`)
                }
            } catch (error: any) {
                console.error(error)
                alert(`Error al subir ${file.name}: ${error?.message || "Error de conexión"}`)
            }
        }

        if (successCount > 0) {
            loadData()
        }
        setUploadingPackId(null)
        if (fileInputRef.current[packId]) {
            fileInputRef.current[packId]!.value = ""
        }
    }

    const handleUploadAgencyDoc = async (file: File) => {
        if (!file) return;
        const mimeType = resolveAllowedMimeType(file)
        if (!mimeType) {
            alert("Formato no permitido. Solo PDF, DOC, DOCX o TXT.")
            if (agencyFileRef.current) agencyFileRef.current.value = ""
            return
        }

        if (data?.storage && data.storage.usedBytes + file.size > data.storage.maxBytes) {
            const availableBytes = Math.max(0, data.storage.maxBytes - data.storage.usedBytes)
            alert(
                `El archivo (${formatBytes(file.size)}) excede el espacio disponible de tu agencia (${formatBytes(availableBytes)} disponibles de ${formatBytes(data.storage.maxBytes)}).`
            )
            if (agencyFileRef.current) agencyFileRef.current.value = ""
            return
        }

        setUploadingAgency(true)
        setUploadProgress(5)
        
        try {
            const tokenRes = await fetch("/api/upload/agency-doc", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    filename: file.name,
                    fileSize: file.size,
                    fileType: mimeType,
                    scope: "agency",
                }),
            })
            const tokenData = await tokenRes.json().catch(() => null)
            if (!tokenRes.ok || !tokenData?.clientToken || !tokenData?.pathname) {
                throw new Error(tokenData?.error || "No se pudo autorizar la subida a la nube.")
            }

            const blob = await put(tokenData.pathname, file, {
                access: "public",
                token: tokenData.clientToken,
                contentType: mimeType,
                multipart: file.size > 4 * 1024 * 1024,
                onUploadProgress: (evt) => {
                    const pct = Math.round(
                        evt.percentage ?? (evt.total ? (evt.loaded / evt.total) * 100 : 0)
                    )
                    setUploadProgress(Math.max(5, Math.min(98, pct)))
                },
            })

            const res = await saveAgencyDocumentRecord(
                file.name,
                blob.url,
                file.size,
                mimeType,
                agencyUploadCategory
            )

            if (res?.success) {
                setUploadProgress(100)
                await loadData(true)
            } else {
                alert("Error al guardar el documento: " + (res?.message || "Respuesta inesperada del servidor"))
            }
        } catch (error: any) {
            console.error(error);
            alert("Error al subir el archivo: " + (error?.message || "Error de conexión"))
        } finally {
            setUploadingAgency(false)
            setUploadProgress(0)
            if (agencyFileRef.current) agencyFileRef.current.value = ""
        }
    }

    const formatBytes = (bytes: number) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    if (loading && !data) {
        return (
            <div className="flex flex-col items-center justify-center p-12 text-slate-500">
                <RefreshCw className="h-8 w-8 animate-spin mb-4 text-teal-600" />
                <p>Cargando biblioteca...</p>
            </div>
        )
    }

    const isSuperAdmin = data?.role === 'SUPER_ADMIN'
    const storagePercent = data?.storage ? (data.storage.usedBytes / data.storage.maxBytes) * 100 : 0

    return (
        <div className="space-y-8 animate-in fade-in duration-300">
            
            {/* VISTA DEL SUPER ADMIN: CREAR PACKS GLOBALES */}
            {isSuperAdmin && (
                <Card className="border shadow-sm border-amber-200">
                    <CardHeader className="bg-amber-50/50 border-b border-amber-100">
                        <CardTitle className="text-amber-800 flex items-center gap-2">
                            <Folder className="h-5 w-5" /> 
                            Gestión Global de Packs (Super Admin)
                        </CardTitle>
                        <CardDescription>Crea carpetas maestras y sube PDFs que las agencias podrán habilitar.</CardDescription>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                        {/* Formulario Crear Pack */}
                        <div className="flex flex-col md:flex-row gap-4 items-end bg-slate-50 p-4 rounded-lg border">
                            <div className="space-y-2 flex-1">
                                <Label>Nombre del Pack (Ej. Insignia Life)</Label>
                                <Input value={newPackName} onChange={(e) => setNewPackName(e.target.value)} placeholder="Nombre oficial" />
                            </div>
                            <div className="space-y-2 flex-1">
                                <Label>Descripción (Opcional)</Label>
                                <Input value={newPackDesc} onChange={(e) => setNewPackDesc(e.target.value)} placeholder="Breve descripción..." />
                            </div>
                            <Button onClick={handleCreatePack} className="bg-amber-600 hover:bg-amber-700 text-white">
                                <Plus className="h-4 w-4 mr-2" /> Crear Pack
                            </Button>
                        </div>

                        {/* Lista de Packs y sus Archivos */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {data?.allPacks?.map((pack: any) => (
                                <Card key={pack.id} className="border shadow-sm">
                                    <CardHeader className="bg-slate-50 border-b py-3 flex flex-row items-center justify-between">
                                        <div>
                                            <CardTitle className="text-sm font-bold text-slate-800">{pack.name}</CardTitle>
                                            {pack.description && <p className="text-xs text-slate-500 mt-1">{pack.description}</p>}
                                        </div>
                                        <Button variant="ghost" size="sm" onClick={() => deleteDocumentPack(pack.id).then(loadData)} className="text-red-500 h-8 w-8 p-0">
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </CardHeader>
                                    <CardContent className="p-4 space-y-4">
                                        <div className="space-y-2">
                                            {pack.documents?.length === 0 ? (
                                                <p className="text-xs text-slate-400 italic">No hay documentos en este pack.</p>
                                            ) : (
                                                CATEGORIES.map(cat => {
                                                    const docsInCat = pack.documents?.filter((d: any) => (d.category || "Otros") === cat) || [];
                                                    if (docsInCat.length === 0) return null;
                                                    return (
                                                        <details key={cat} className="mb-2 group">
                                                            <summary className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1 cursor-pointer list-none select-none hover:text-teal-600 transition-colors">
                                                                <ChevronRight className="h-3 w-3 text-slate-400 transition-transform group-open:rotate-90" />
                                                                <FolderOpen className="h-3 w-3" /> {cat}
                                                            </summary>
                                                            <div className="space-y-1 pl-2 border-l-2 border-slate-100 ml-1.5">
                                                                {docsInCat.map((doc: any) => (
                                                                    <div key={doc.id} className="flex items-center justify-between bg-white border p-1.5 rounded text-xs">
                                                                        <div className="flex items-center gap-2 truncate flex-1">
                                                                            <FileText className="h-3 w-3 text-blue-500 flex-shrink-0" />
                                                                            <span className="truncate">{doc.name}</span>
                                                                            <span className="text-slate-400 text-[10px]">({formatBytes(doc.fileSize)})</span>
                                                                        </div>
                                                                        <div className="flex items-center gap-1">
                                                                            <Select 
                                                                                value={doc.category || "Otros"} 
                                                                                onValueChange={(val) => {
                                                                                    updateGlobalDocumentCategory(doc.id, val).then(() => loadData())
                                                                                }}
                                                                            >
                                                                                <SelectTrigger className="h-6 w-24 text-[10px] bg-slate-50 border-transparent hover:border-slate-200 focus:ring-0 shadow-none">
                                                                                    <SelectValue placeholder="Mover..." />
                                                                                </SelectTrigger>
                                                                                <SelectContent>
                                                                                    {CATEGORIES.map(c => (
                                                                                        <SelectItem key={c} value={c} className="text-[10px]">{c}</SelectItem>
                                                                                    ))}
                                                                                </SelectContent>
                                                                            </Select>
                                                                            <Button variant="ghost" size="sm" onClick={() => deleteGlobalDocument(doc.id).then(loadData)} className="text-red-500 h-6 w-6 p-0 flex-shrink-0">
                                                                                <Trash2 className="h-3 w-3" />
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </details>
                                                    )
                                                })
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 pt-2 border-t">
                                            <div className="w-32 flex-shrink-0">
                                                <Select value={packUploadCategory[pack.id] || "Otros"} onValueChange={(val) => setPackUploadCategory(prev => ({...prev, [pack.id]: val}))}>
                                                    <SelectTrigger className="h-8 text-xs">
                                                        <SelectValue placeholder="Categoría" />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {CATEGORIES.map(cat => (
                                                            <SelectItem key={cat} value={cat} className="text-xs">{cat}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <Input 
                                                type="file" 
                                                className="text-xs file:text-xs" 
                                                accept=".pdf,.doc,.docx,.txt"
                                                multiple
                                                ref={(el) => { fileInputRef.current[pack.id] = el }}
                                                onChange={(e) => {
                                                    const files = e.target.files
                                                    if (files && files.length > 0) {
                                                        handleUploadToPack(pack.id, files)
                                                    }
                                                }}
                                                disabled={uploadingPackId === pack.id}
                                            />
                                            {uploadingPackId === pack.id && <RefreshCw className="h-4 w-4 animate-spin text-teal-600" />}
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* VISTA DEL ADMIN: CONDICIONES GENERALES POR COMPAÑÍA EN MI BIBLIOTECA */}
            <Card className="border shadow-sm">
                <CardHeader className="bg-slate-50/50 border-b">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <CardTitle className="text-slate-800 flex items-center gap-2">
                                <BookOpen className="h-5 w-5 text-indigo-600" />
                                Condiciones Generales por Compañía
                                {data?.agencyName && (
                                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                        {data.agencyName}
                                    </span>
                                )}
                            </CardTitle>
                            <CardDescription className="mt-1">
                                Prende o apaga las aseguradoras cuyos PDFs de Condiciones Generales deseas mostrar en &ldquo;Mi Biblioteca&rdquo; para tu equipo (independiente del Asistente IA).
                            </CardDescription>
                        </div>
                        {(data?.allLibraryInsurers?.length || 0) > 0 && (
                            <div className="flex items-center gap-2 shrink-0">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={
                                        busyInsurer === "__ALL__" ||
                                        (data?.enabledLibraryInsurers?.length || 0) === (data?.allLibraryInsurers?.length || 0)
                                    }
                                    onClick={() => handleSetAllLibraryInsurers(true)}
                                    className="h-8 text-xs font-semibold"
                                >
                                    Activar todas ({data?.allLibraryInsurers?.length || 0})
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={
                                        busyInsurer === "__ALL__" ||
                                        (data?.enabledLibraryInsurers?.length || 0) === 0
                                    }
                                    onClick={() => handleSetAllLibraryInsurers(false)}
                                    className="h-8 text-xs font-semibold text-slate-600"
                                >
                                    Apagar todas
                                </Button>
                            </div>
                        )}
                    </div>
                </CardHeader>
                <CardContent className="p-6">
                    {(data?.allLibraryInsurers?.length || 0) === 0 ? (
                        <p className="text-sm text-slate-500 italic">No hay compañías cargadas en el catálogo de Condiciones Generales.</p>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                            {data.allLibraryInsurers.map((ins: { name: string; count: number }) => {
                                const isEnabled = (data?.enabledLibraryInsurers || []).includes(ins.name)
                                return (
                                    <div
                                        key={ins.name}
                                        className={`p-4 rounded-lg border flex items-start justify-between gap-4 transition-colors ${
                                            isEnabled ? "bg-teal-50/30 border-teal-200" : "bg-white"
                                        }`}
                                    >
                                        <div>
                                            <h4 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                                                <Building2 className={`h-4 w-4 shrink-0 ${isEnabled ? "text-teal-600" : "text-slate-400"}`} />
                                                {ins.name}
                                            </h4>
                                            <p className="text-xs text-slate-500 mt-1">
                                                {ins.count} {ins.count === 1 ? "PDF incluido" : "PDFs incluidos"}
                                            </p>
                                        </div>
                                        <Switch
                                            checked={isEnabled}
                                            disabled={busyInsurer === ins.name || busyInsurer === "__ALL__"}
                                            onCheckedChange={(checked) => handleToggleLibraryInsurer(ins.name, checked)}
                                        />
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* VISTA DEL ADMIN: SUSCRIPCION A PACKS GLOBALES */}
            <Card className="border shadow-sm">
                <CardHeader className="bg-slate-50/50 border-b">
                    <CardTitle className="text-slate-800">Catálogo de Packs Oficiales</CardTitle>
                    <CardDescription>Habilita los manuales y documentos globales que deseas que vean los agentes de tu promotoría.</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {data?.allPacks?.map((pack: any) => {
                            const isEnabled = data.enabledPacksList?.includes(pack.id)
                            return (
                                <div key={pack.id} className={`p-4 rounded-lg border flex items-start justify-between gap-4 transition-colors ${isEnabled ? 'bg-teal-50/30 border-teal-200' : 'bg-white'}`}>
                                    <div>
                                        <h4 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                                            <Folder className="h-4 w-4 text-amber-500" />
                                            {pack.name}
                                        </h4>
                                        <p className="text-xs text-slate-500 mt-1">{pack.documents?.length || 0} archivos incluidos</p>
                                    </div>
                                    <Switch 
                                        checked={isEnabled} 
                                        onCheckedChange={(checked) => {
                                            setData((prev: any) => {
                                                if (!prev) return prev
                                                const cur: string[] = prev.enabledPacksList || []
                                                const next = checked
                                                    ? Array.from(new Set([...cur, pack.id]))
                                                    : cur.filter((id) => id !== pack.id)
                                                return { ...prev, enabledPacksList: next }
                                            })
                                            toggleAgencyPack(pack.id, checked).then(() => loadData(true))
                                        }} 
                                    />
                                </div>
                            )
                        })}
                    </div>
                </CardContent>
            </Card>

            {/* VISTA DEL ADMIN: DOCUMENTOS PROPIOS (80MB) */}
            <Card className="border shadow-sm">
                <CardHeader className="bg-slate-50/50 border-b">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <CardTitle className="text-slate-800">Documentos Internos de la Agencia</CardTitle>
                            <CardDescription>Sube guías y políticas exclusivas para tu equipo.</CardDescription>
                        </div>
                        {data?.storage && (
                            <div className="text-right">
                                <div className="text-xs font-medium text-slate-600 mb-1">
                                    Almacenamiento: {formatBytes(data.storage.usedBytes)} / {formatBytes(data.storage.maxBytes)}
                                </div>
                                <div className="w-full md:w-48 h-2 bg-slate-100 rounded-full overflow-hidden">
                                    <div 
                                        className={`h-full transition-all ${storagePercent > 90 ? 'bg-red-500' : storagePercent > 70 ? 'bg-amber-500' : 'bg-teal-500'}`} 
                                        style={{ width: `${Math.min(100, storagePercent)}%` }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </CardHeader>
                <CardContent className="p-6">
                    <div className="flex flex-col md:flex-row gap-6">
                        
                        {/* Zona de Subida */}
                        <div className="md:w-1/3 space-y-4">
                            <div className="p-6 border-2 border-dashed rounded-xl bg-slate-50 text-center space-y-4">
                                <div className="mx-auto w-12 h-12 bg-white rounded-full shadow-sm flex items-center justify-center border">
                                    <Upload className="h-5 w-5 text-slate-400" />
                                </div>
                                <div>
                                    <p className="text-sm font-medium text-slate-700">Subir nuevo documento</p>
                                    <p className="text-xs text-slate-500 mt-1">PDF, Word o TXT</p>
                                </div>
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-700">Categoría (Carpeta)</Label>
                                        <Select value={agencyUploadCategory} onValueChange={setAgencyUploadCategory}>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Selecciona una categoría" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {CATEGORIES.map(cat => (
                                                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-2">
                                        <Label className="text-xs font-bold text-slate-700">Subir Archivo</Label>
                                        <Input 
                                            type="file" 
                                            className="text-sm bg-slate-50 border-slate-200"
                                            accept=".pdf,.doc,.docx,.txt"
                                            ref={agencyFileRef}
                                            onChange={(e) => {
                                                const file = e.target.files?.[0]
                                                if (file) handleUploadAgencyDoc(file)
                                            }}
                                            disabled={uploadingAgency || storagePercent >= 100}
                                        />
                                    </div>
                                </div>
                                {uploadingAgency && (
                                    <div className="space-y-1">
                                        <p className="text-xs font-bold text-teal-600">Subiendo a la nube... {uploadProgress}%</p>
                                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                            <div 
                                                className="h-full bg-teal-500 transition-all duration-300"
                                                style={{ width: `${uploadProgress}%` }}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                            
                            <div className="bg-blue-50 text-blue-800 p-3 rounded-lg text-xs flex items-start gap-2">
                                <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                                <p>Recomendamos comprimir tus PDFs antes de subirlos para no agotar tus 80MB de capacidad.</p>
                            </div>
                        </div>

                        {/* Lista de Documentos */}
                        <div className="md:w-2/3 border rounded-lg overflow-hidden flex flex-col h-[500px]">
                            <div className="bg-slate-50 px-4 py-2 border-b text-xs font-bold text-slate-500">Archivos Subidos</div>
                            <div className="flex-1 overflow-y-auto">
                                {data?.agencyDocs?.length === 0 ? (
                                    <div className="p-8 text-center text-slate-400 text-sm">
                                        No has subido ningún documento interno aún.
                                    </div>
                                ) : (
                                    <div className="space-y-4 p-2">
                                        {CATEGORIES.map(cat => {
                                            const docsInCat = data?.agencyDocs?.filter((d: any) => (d.category || "Otros") === cat) || [];
                                            if (docsInCat.length === 0) return null;
                                            return (
                                                <details key={cat} className="border rounded-md overflow-hidden group bg-white">
                                                    <summary className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 flex items-center gap-2 border-b cursor-pointer list-none select-none hover:bg-slate-100 transition-colors">
                                                        <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
                                                        <FolderOpen className="h-4 w-4 text-slate-500" /> {cat}
                                                    </summary>
                                                    <div className="divide-y bg-white">
                                                        {docsInCat.map((doc: any) => (
                                                            <div key={doc.id} className="flex items-center justify-between p-3 hover:bg-slate-50 transition-colors">
                                                                <div className="flex items-center gap-3">
                                                                    <div className="w-8 h-8 rounded bg-teal-100 flex items-center justify-center flex-shrink-0">
                                                                        <FileText className="h-4 w-4 text-teal-700" />
                                                                    </div>
                                                                    <div>
                                                                        <p className="text-sm font-medium text-slate-700 line-clamp-1">{doc.name}</p>
                                                                        <p className="text-xs text-slate-500">{formatBytes(doc.fileSize)}</p>
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-2">
                                                                    <Select 
                                                                        value={doc.category || "Otros"} 
                                                                        onValueChange={(val) => {
                                                                            updateAgencyDocumentCategory(doc.id, val).then(() => loadData())
                                                                        }}
                                                                    >
                                                                        <SelectTrigger className="h-7 w-28 text-[10px] bg-slate-50 border-transparent hover:border-slate-200 focus:ring-0 shadow-none">
                                                                            <SelectValue placeholder="Mover..." />
                                                                        </SelectTrigger>
                                                                        <SelectContent>
                                                                            {CATEGORIES.map(c => (
                                                                                <SelectItem key={c} value={c} className="text-[10px]">{c}</SelectItem>
                                                                            ))}
                                                                        </SelectContent>
                                                                    </Select>
                                                                    <Button variant="outline" size="sm" asChild className="text-xs h-7">
                                                                        <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer">Ver</a>
                                                                    </Button>
                                                                    <Button variant="ghost" size="sm" onClick={() => {
                                                                        deleteAgencyDocument(doc.id).then((res) => {
                                                                            if (res && !res.success) alert(res.message);
                                                                            loadData();
                                                                        })
                                                                    }} className="text-red-500 hover:text-red-700 hover:bg-red-50 h-7 w-7 p-0 flex-shrink-0">
                                                                        <Trash2 className="h-4 w-4" />
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </details>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>

                    </div>
                </CardContent>
            </Card>

        </div>
    )
}
