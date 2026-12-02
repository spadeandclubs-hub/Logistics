import React, { useState, useMemo, useEffect } from 'react';
import {
  Upload,
  FileSpreadsheet,
  FileText,
  Shuffle,
  CheckCircle2,
  AlertCircle,
  X,
  Download,
  Users,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DeliveryRoute,
  TeamMember,
  DocType,
  DocumentEntry,
  OrderType,
  DeliveryRemark,
  RouteCategory,
  ROUTE_CATEGORIES,
  inferRouteCategory,
  normalizeDeliveryRemark,
} from '../types/logistics';
import {
  extractManifestFromPDF,
  renderPdfPagesToImages,
  fileToImagePart,
  PdfPageImage,
} from '../utils/pdfParser';

interface ImportDistributionModalProps {
  isOpen: boolean;
  onClose: () => void;
  teamMembers: TeamMember[];
  onImportRoutes: (newRoutes: DeliveryRoute[]) => void;
}

interface ParsedItem {
  id: string;
  companyName: string;
  purposeItemDescription: string;
  docType: DocType;
  docNumber: string;
  documents?: DocumentEntry[];
  orderType: OrderType;
  orderNumber: string;
  address: string;
  scheduleDate: string;
  remarks: DeliveryRemark;
  delayedReason?: string;
  receivedReleasedBy?: string;
  driverTimeIn?: string;
  driverTimeOut?: string;
  kmBattValue?: string;
  notes?: string;
  category: RouteCategory;
  deliveryVehicle?: string;
  assignedDriverId: string;
  assignedStaffId: string;
}

interface DetectedFormHeader {
  scheduleDate?: string;
  driverName?: string;
  staffName?: string;
  deliveryVan?: string;
}

export const ImportDistributionModal: React.FC<ImportDistributionModalProps> = ({
  isOpen,
  onClose,
  teamMembers,
  onImportRoutes,
}) => {
  const [activeStep, setActiveStep] = useState<'upload' | 'preview'>('upload');
  const [pasteContent, setPasteContent] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [detectedFormHeader, setDetectedFormHeader] = useState<DetectedFormHeader | null>(null);

  // Available Drivers and Staff
  const drivers = useMemo(
    () => teamMembers.filter((m) => m.position === 'Driver' || m.position === 'Hybrid'),
    [teamMembers]
  );

  const deliveryStaff = useMemo(
    () => teamMembers.filter((m) => m.position === 'Del. Staff' || m.position === 'Hybrid'),
    [teamMembers]
  );

  // Selected crew members to participate in auto-distribution
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>(() =>
    drivers.map((d) => d.id)
  );
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>(() =>
    deliveryStaff.map((s) => s.id)
  );

  useEffect(() => {
    setSelectedDriverIds((prev) => {
      const validIds = new Set(drivers.map((d) => d.id));
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length > 0 ? kept : drivers.map((d) => d.id);
    });
  }, [drivers]);

  useEffect(() => {
    setSelectedStaffIds((prev) => {
      const validIds = new Set(deliveryStaff.map((s) => s.id));
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length > 0 ? kept : deliveryStaff.map((s) => s.id);
    });
  }, [deliveryStaff]);

  // Auto-distribution strategy
  const [distributionStrategy, setDistributionStrategy] = useState<'round-robin' | 'paired'>('round-robin');

  // Parsed and distributed list
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);

  // Workload counts in preview
  const workloadCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    parsedItems.forEach((item) => {
      if (item.assignedDriverId) {
        counts[item.assignedDriverId] = (counts[item.assignedDriverId] || 0) + 1;
      }
    });
    return counts;
  }, [parsedItems]);

  // Sample CSV template data
  const sampleCsvData = `Company Name,Purpose Item Description,Doc Type,Doc Number,Order Type,Order Number,Address,Schedule Date,Remarks
First Philec Transformers,2 Sets 50kVA Distribution Transformers,DR,5501,PO,91024,First Cavite Industrial Estate,2026-11-08,Scheduled
Robinsons Retail Distribution,80 Cartons Fast Moving Packaged Goods,SI,1099,SO,44102,Ortigas Commerce Logistics,2026-11-08,Delivered
Universal Robina Corp.,15 Bundles Flexible Food Grade Packaging,CR,3302,SO,88219,Cabuyao Industrial Yard Laguna,2026-11-08,Done Collection
Petron Lubricants Bataan,10 Drums Heavy Industrial Gear Oil,DR,7124,PO,67109,Pier 4 Harbor Center Manila,2026-11-08,Done Del. c/o 3rd Party
San Miguel Foods Hub,4 Pallets Sanitized Storage Crates,AR,9921,PO,82103,Muntinlupa Supply Depot,2026-11-08,Scheduled
DMCI Power Infrastructure,6 Spools Armored Underground Cables,POR,4092,PO,77102,Pasig Engineering Hub,2026-11-08,Done Pull-out/Pick-up`;

  // Download CSV template
  const handleDownloadTemplate = () => {
    const blob = new Blob([sampleCsvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'NTI_Logistics_Delivery_Import_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Download Sample PDF Manifest for testing PDF Import
  const handleDownloadSamplePdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 22, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('NTI LOGISTICS OPERATIONS - DISPATCH MANIFEST', 14, 10);
    doc.setFontSize(9);
    doc.setTextColor(56, 189, 248);
    doc.text('OFFICIAL IMPORT TEST MANIFEST PDF &bull; READY FOR IMPORT & DISTRIBUTE', 14, 16);

    const headers = [
      ['#', 'Status', 'Date', 'Driver', 'Staff', 'Company Name', 'Item Description', 'Doc #', 'PO/SO #', 'Driver In/Out', 'Staff In/Out'],
    ];
    const rows = [
      ['1', 'Delivered', '2026-11-08', 'Rodrigo Santos', 'Arnel Bautista', 'Apex Precision Engineering Corp.', '12 Crates CNC Spare Parts & Machine Bearings', 'DR #4190', 'PO #84920', '08:15 AM / 09:20 AM', '08:20 AM / 09:15 AM'],
      ['2', 'Delayed', '2026-11-08', 'Ernesto Dela Cruz', 'Jayson Mendoza', 'Trans-Pacific Medical Supplies Ltd.', '45 Cartons Diagnostic Reagents & PPE Kits', 'SI #11048', 'SO #11048', '10:30 AM / 12:15 PM', '10:35 AM / 12:10 PM'],
      ['3', 'Done Pull-out/Pick-up', '2026-11-08', 'Mark Ramos', 'Arnel Bautista', 'Vanguard Industrial Solutions Inc.', '5 Units Electrical Panels (Return)', 'POR #5501', 'SO #20491', '02:15 PM / 03:10 PM', '02:20 PM / 03:05 PM'],
      ['4', 'Done Collection', '2026-11-07', 'Ernesto Dela Cruz', 'Jayson Mendoza', 'Metro Clean Energy Utilities', '20 Rolls Copper Feeder Cables', 'CR #9021', 'PO #78233', '03:30 PM / 04:15 PM', '03:35 PM / 04:10 PM'],
      ['5', 'Scheduled', '2026-11-08', 'Danilo Navarro', 'Kevin Alcantara', 'First Philec Transformers Corp.', '2 Sets 50kVA Distribution Transformers', 'DR #5501', 'PO #91024', '—', '—'],
    ];

    autoTable(doc, {
      startY: 26,
      head: headers,
      body: rows,
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2 },
    });

    doc.save('NTI_Sample_Delivery_Manifest.pdf');
  };

  // Quick load sample batch
  const handleLoadSampleBatch = () => {
    setPasteContent(sampleCsvData);
    setErrorMsg(null);
  };

  const splitDelimitedLine = (line: string, delimiter: string): string[] => {
    if (delimiter !== ',') {
      return line.split(delimiter).map((p) => p.trim().replace(/^["']|["']$/g, ''));
    }
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim().replace(/^["']|["']$/g, ''));
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim().replace(/^["']|["']$/g, ''));
    return result;
  };

  // Smart parser converting string text (from CSV, JSON, or PDF) to RawItems
  const parseRawTextToItems = (text: string): Omit<ParsedItem, 'assignedDriverId' | 'assignedStaffId'>[] => {
    const trimmed = text.trim();
    const rawItems: Omit<ParsedItem, 'assignedDriverId' | 'assignedStaffId'>[] = [];
    const validDocTypes: DocType[] = ['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR', 'NO DOCS'];
    const validRemarks: DeliveryRemark[] = [
      'Delivered',
      'Delayed',
      'Done Pull-out/Pick-up',
      'Done Collection',
      'Done Countering',
      'Done Del. c/o 3rd Party',
      'Done Pick-up c/o Sales/NTI Employee',
      'Done Pick-up c/o Client',
      'In Transit',
      'Scheduled',
    ];

    // 1. JSON check
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      const json = JSON.parse(trimmed);
      json.forEach((item: any, i: number) => {
        const parsedRemarks = item.remarks ? normalizeDeliveryRemark(item.remarks) : 'Scheduled';
        const parsedDocType = (validDocTypes.includes(item.docType) ? item.docType : 'DR') as DocType;
        const parsedCategory: RouteCategory = ROUTE_CATEGORIES.includes(item.category)
          ? item.category
          : inferRouteCategory({ category: undefined, remarks: parsedRemarks, docType: parsedDocType });
        rawItems.push({
          id: `import-${Date.now()}-${i}`,
          companyName: String(item.companyName || item.company || `Company ${i + 1}`).trim().toUpperCase(),
          purposeItemDescription: String(item.purposeItemDescription || item.items || item.description || 'Cargo Items').trim().toUpperCase(),
          docType: parsedDocType,
          docNumber: item.docNumber !== undefined ? String(item.docNumber).trim().toUpperCase() : 'N/A',
          documents: Array.isArray(item.documents)
            ? item.documents.map((d: any) => ({
                ...d,
                docNumber: String(d?.docNumber || '').trim().toUpperCase(),
              }))
            : undefined,
          orderType: (item.orderType === 'SO' ? 'SO' : 'PO') as OrderType,
          orderNumber: item.orderNumber !== undefined ? String(item.orderNumber).trim().toUpperCase() : 'N/A',
          address: String(item.address || 'Metro Manila Dispatch Zone').trim().toUpperCase(),
          scheduleDate: item.scheduleDate || item.date || new Date().toISOString().slice(0, 10),
          remarks: parsedRemarks,
          delayedReason: item.delayedReason ? String(item.delayedReason).trim().toUpperCase() : undefined,
          receivedReleasedBy: String(item.receivedReleasedBy || '').trim().toUpperCase(),
          driverTimeIn: String(item.timeIn || '').trim().toUpperCase(),
          driverTimeOut: String(item.timeOut || '').trim().toUpperCase(),
          category: parsedCategory,
        });
      });
      return rawItems;
    }

    // 2. Line by line parsing (CSV, TSV, or PDF grouped lines)
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);

    lines.forEach((line, index) => {
      // Skip header lines
      const lower = line.toLowerCase();
      if (
        (lower.includes('company') && (lower.includes('doc') || lower.includes('purpose') || lower.includes('item'))) ||
        lower.includes('nti logistics operations') ||
        lower.includes('daily delivery route manifest') ||
        lower.includes('delivery schedule form') ||
        lower.includes('northgate') ||
        lower.includes('technologies, inc') ||
        lower.includes('please indicate if') ||
        lower.includes('time of dispatch') ||
        lower.includes('time of arrival') ||
        lower.startsWith('# , status') ||
        lower.startsWith('code , document')
      ) {
        return;
      }

      // Split line by comma, pipe, or tab
      const isTab = line.includes('\t');
      const isPipe = line.includes('|');
      const delimiter = isTab ? '\t' : isPipe ? '|' : ',';

      const parts = splitDelimitedLine(line, delimiter);
      if (parts.length >= 2) {
        let companyIndex = 0;
        let itemIndex = 1;
        let docType: DocType = 'DR';
        let docNumber = '';
        const extractedDocs: DocumentEntry[] = [];
        let orderType: OrderType = 'PO';
        let orderNumber = '';
        let scheduleDate = new Date().toISOString().slice(0, 10);
        let remarks: DeliveryRemark = 'Scheduled';

        // Check if first column is just a row number
        if (/^\d+$/.test(parts[0]) && parts.length > 3) {
          if (validRemarks.some((r) => parts[1]?.includes(r))) {
            remarks = normalizeDeliveryRemark(validRemarks.find((r) => parts[1]?.includes(r)) || 'Scheduled');
            if (/\d{4}-\d{2}-\d{2}/.test(parts[2])) {
              scheduleDate = parts[2];
            }
            if (parts.length >= 7) {
              companyIndex = 5;
              itemIndex = 6;
            }
          } else {
            companyIndex = 1;
            itemIndex = 2;
          }
        }

        const companyName = parts[companyIndex] || `Company ${index + 1}`;
        const purposeItemDescription = parts[itemIndex] || 'General Cargo & Supplies';

        // Scan all tokens in line for DocType(s), PO/SO, and Date
        for (const token of parts) {
          const docMatches = token.matchAll(/\b(DR|SI|CR|RR|RC|LAF|AR|POR|SAR)\s*(?:#|:)?\s*([A-Za-z0-9-]+)?/gi);
          for (const match of docMatches) {
            const matchedCode = match[1].toUpperCase() as DocType;
            const matchedNum = (match[2] || '').trim();
            if (matchedNum || token.toUpperCase().includes(`${matchedCode}#`) || token.trim().toUpperCase() === matchedCode) {
              extractedDocs.push({
                id: `doc-${Date.now()}-${index}-${extractedDocs.length}`,
                docType: matchedCode,
                docNumber: matchedNum || 'N/A',
              });
            }
          }

          const poMatch = token.match(/\b(PO|SO)\s*(?:#|:)?\s*([A-Za-z0-9-]+)/i);
          if (poMatch) {
            orderType = poMatch[1].toUpperCase() as OrderType;
            orderNumber = poMatch[2];
          }

          const dateMatch = token.match(/\b(\d{4}-\d{2}-\d{2})\b/);
          if (dateMatch) {
            scheduleDate = dateMatch[1];
          }
        }

        if (extractedDocs.length > 0) {
          docType = extractedDocs[0].docType;
          docNumber = extractedDocs[0].docNumber;
        } else if (/\bNO\s*DOCS?\b/i.test(line)) {
          docType = 'NO DOCS';
          docNumber = 'N/A';
        } else {
          docNumber = 'N/A';
        }
        if (!orderNumber) {
          orderNumber = 'N/A';
        }

        for (const rem of validRemarks) {
          if (line.includes(rem)) {
            remarks = normalizeDeliveryRemark(rem);
            break;
          }
        }
        if (remarks === 'Scheduled') {
          if (/\bdone\b/i.test(line)) {
            remarks = 'Delivered';
          } else if (/\b(too much load|delay|delayed|resched|change courier)\b/i.test(line)) {
            remarks = 'Delayed';
          }
        }

        // Detect Route Category from explicit text or remarks/docType
        const lowerLine = line.toLowerCase();
        let category: RouteCategory | undefined = ROUTE_CATEGORIES.find((cat) =>
          lowerLine.includes(cat.toLowerCase())
        );
        if (!category) {
          if (lowerLine.includes('countering')) {
            category = 'Countering';
          } else if (lowerLine.includes('3rd party') || lowerLine.includes('third party')) {
            category = 'Del. c/o 3rd Party';
          } else if (lowerLine.includes('sales') || lowerLine.includes('nti employee')) {
            category = 'Pick-up c/o Sales/NTI Employee';
          } else if (lowerLine.includes('client') && lowerLine.includes('pick')) {
            category = 'Pick-up c/o Client';
          } else if (lowerLine.includes('pick up') || lowerLine.includes('pick-up') || lowerLine.includes('pull-out') || lowerLine.includes('pull out')) {
            category = 'Pull-out/Pick-up';
          } else if (lowerLine.includes('give cr') || lowerLine.includes('collection')) {
            category = 'Collection';
          } else {
            category = inferRouteCategory({ category: undefined, remarks, docType });
          }
        }

        rawItems.push({
          id: `import-${Date.now()}-${index}`,
          companyName: companyName.trim().toUpperCase(),
          purposeItemDescription: purposeItemDescription.trim().toUpperCase(),
          docType,
          docNumber: docNumber.trim().toUpperCase(),
          documents:
            extractedDocs.length > 0
              ? extractedDocs.map((d) => ({ ...d, docNumber: d.docNumber.trim().toUpperCase() }))
              : undefined,
          orderType,
          orderNumber: orderNumber.trim().toUpperCase(),
          address: (parts[6] && parts.length >= 8 && !validDocTypes.includes(parts[6] as DocType) ? parts[6] : 'Metro Manila Distribution Area').trim().toUpperCase(),
          scheduleDate,
          remarks,
          category,
        });
      }
    });

    return rawItems;
  };

  // Vision/OCR parser via server-side Gemini endpoint for scanned PDFs & image forms
  const parseManifestWithVision = async (
    images: PdfPageImage[],
    extractedText?: string
  ): Promise<Omit<ParsedItem, 'assignedDriverId' | 'assignedStaffId'>[]> => {
    const res = await fetch('/api/parse-manifest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images, extractedText }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Could not extract rows from scanned PDF manifest.');
    }

    const validDocTypes: DocType[] = ['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR'];
    const validRemarks: DeliveryRemark[] = [
      'Delivered',
      'Delayed',
      'Done Pull-out/Pick-up',
      'Done Collection',
      'Done Countering',
      'Done Del. c/o 3rd Party',
      'Done Pick-up c/o Sales/NTI Employee',
      'Done Pick-up c/o Client',
      'In Transit',
      'Scheduled',
    ];

    const headerDate =
      typeof data.scheduleDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.scheduleDate.trim())
        ? data.scheduleDate.trim()
        : new Date().toISOString().slice(0, 10);

    setDetectedFormHeader({
      scheduleDate: headerDate,
      driverName: data.driverName || undefined,
      staffName: data.staffName || undefined,
      deliveryVan: data.deliveryVan || undefined,
    });

    const apiRoutes = Array.isArray(data.routes) ? data.routes : [];
    const headerNoteParts: string[] = [];
    if (data.driverName) headerNoteParts.push(`Form Driver: ${data.driverName}`);
    if (data.deliveryVan) headerNoteParts.push(`Van: ${data.deliveryVan}`);
    const headerNotePrefix = headerNoteParts.length > 0 ? `${headerNoteParts.join(' • ')}. ` : '';

    const items: Omit<ParsedItem, 'assignedDriverId' | 'assignedStaffId'>[] = apiRoutes
      .filter((r: any) => r && (r.companyName || r.purposeItemDescription))
      .map((r: any, idx: number) => {
        const docs: DocumentEntry[] = Array.isArray(r.documents)
          ? r.documents
              .filter((d: any) => d && validDocTypes.includes(String(d.docType).toUpperCase() as DocType))
              .map((d: any, dIdx: number) => ({
                id: `doc-${Date.now()}-${idx}-${dIdx}`,
                docType: String(d.docType).toUpperCase() as DocType,
                docNumber: String(d.docNumber || 'N/A').trim(),
              }))
          : [];

        const primaryDocType: DocType = docs[0]?.docType || 'DR';
        const primaryDocNumber: string = docs[0]?.docNumber || 'N/A';

        const remarks: DeliveryRemark = r.normalizedRemark
          ? normalizeDeliveryRemark(r.normalizedRemark)
          : 'Scheduled';

        const category: RouteCategory = ROUTE_CATEGORIES.includes(r.category)
          ? r.category
          : inferRouteCategory({ category: undefined, remarks, docType: primaryDocType });

        const orderType: OrderType = String(r.orderType).toUpperCase() === 'SO' ? 'SO' : 'PO';
        const orderNumber = r.orderNumber ? String(r.orderNumber).trim() : 'N/A';

        const rawNotes: string[] = [];
        if (headerNotePrefix) rawNotes.push(headerNotePrefix.trim());
        if (r.remarksRaw && r.remarksRaw !== remarks) rawNotes.push(`Sheet Remark: ${r.remarksRaw}`);

        return {
          id: `import-vision-${Date.now()}-${idx}`,
          companyName: String(r.companyName || `Company ${idx + 1}`).trim().toUpperCase(),
          purposeItemDescription: String(r.purposeItemDescription || 'General Cargo').trim().toUpperCase(),
          docType: primaryDocType,
          docNumber: primaryDocNumber.trim().toUpperCase(),
          documents:
            docs.length > 0
              ? docs.map((d) => ({ ...d, docNumber: d.docNumber.trim().toUpperCase() }))
              : undefined,
          orderType,
          orderNumber: orderNumber.trim().toUpperCase(),
          address: 'METRO MANILA DISTRIBUTION AREA',
          scheduleDate: headerDate,
          remarks,
          delayedReason: r.delayedReason ? String(r.delayedReason).trim().toUpperCase() : undefined,
          receivedReleasedBy: r.receivedReleasedBy ? String(r.receivedReleasedBy).trim().toUpperCase() : '',
          driverTimeIn: r.timeIn ? String(r.timeIn).trim().toUpperCase() : '',
          driverTimeOut: r.timeOut ? String(r.timeOut).trim().toUpperCase() : '',
          kmBattValue: r.kmReading ? String(r.kmReading).trim().toUpperCase() : '',
          notes: rawNotes.join(' ').trim().toUpperCase(),
          category,
          deliveryVehicle: data.deliveryVan ? String(data.deliveryVan).trim().toUpperCase() : undefined,
        };
      });

    // Populate pasteContent with clean structured summary lines so Edit Source reflects extracted data
    if (items.length > 0) {
      const summaryLines = [
        'Company Name | Purpose Item Description | Documents | PO/SO | Date | Remarks | Category',
        ...items.map((it) => {
          const docSummary =
            it.documents && it.documents.length > 0
              ? it.documents.map((d) => `${d.docType}# ${d.docNumber}`).join(' / ')
              : 'N/A';
          const orderSummary = it.orderNumber === 'N/A' ? 'N/A' : `${it.orderType}# ${it.orderNumber}`;
          return `${it.companyName} | ${it.purposeItemDescription} | ${docSummary} | ${orderSummary} | ${it.scheduleDate} | ${it.remarks} | ${it.category}`;
        }),
      ];
      setPasteContent(summaryLines.join('\n'));
    }

    return items;
  };

  // Automatic distribution algorithm
  const distributeRoutes = (rawItems: Omit<ParsedItem, 'assignedDriverId' | 'assignedStaffId'>[]): ParsedItem[] => {
    const activeDrivers = drivers.filter((d) => selectedDriverIds.includes(d.id));
    const activeStaff = deliveryStaff.filter((s) => selectedStaffIds.includes(s.id));

    const driverPool = activeDrivers.length > 0 ? activeDrivers : drivers;
    const staffPool = activeStaff.length > 0 ? activeStaff : deliveryStaff;

    return rawItems.map((item, index) => {
      let driver: TeamMember | undefined;
      let staff: TeamMember | undefined;

      if (driverPool.length > 0) {
        if (distributionStrategy === 'paired' && staffPool.length > 0) {
          const pairIndex = index % Math.max(driverPool.length, staffPool.length);
          driver = driverPool[pairIndex % driverPool.length];
        } else {
          driver = driverPool[index % driverPool.length];
        }
      }

      if (staffPool.length > 0) {
        if (distributionStrategy === 'paired' && driverPool.length > 0) {
          const pairIndex = index % Math.max(driverPool.length, staffPool.length);
          staff = staffPool[pairIndex % staffPool.length];
        } else {
          staff = staffPool[index % staffPool.length];
        }
      }

      return {
        ...item,
        assignedDriverId: driver?.id || '',
        assignedStaffId: staff?.id || '',
      };
    });
  };

  // File Upload handler (PDF, Scanned Image Forms, CSV, JSON, TXT)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportedFileName(file.name);
    setDetectedFormHeader(null);
    setErrorMsg(null);

    const lowerName = file.name.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp)$/i.test(lowerName);

    if (isPdf) {
      setIsExtractingPdf(true);
      try {
        const pdfResult = await extractManifestFromPDF(file);

        // 1. If digital text exists, try structured text parsing first
        if (!pdfResult.isScanned && pdfResult.text.trim().length > 0) {
          setPasteContent(pdfResult.text);
          const parsedTextItems = parseRawTextToItems(pdfResult.text);
          if (parsedTextItems.length > 0) {
            const distributed = distributeRoutes(parsedTextItems);
            setParsedItems(distributed);
            setActiveStep('preview');
            return;
          }
        }

        // 2. Scanned PDF (image-only) or irregular PDF layout -> render pages and parse via Vision OCR
        const pageImages =
          pdfResult.pageImages.length > 0
            ? pdfResult.pageImages
            : await renderPdfPagesToImages(file);

        if (pageImages.length === 0) {
          throw new Error('Could not render pages from this PDF file.');
        }

        const visionItems = await parseManifestWithVision(pageImages, pdfResult.text);
        if (visionItems.length > 0) {
          const distributed = distributeRoutes(visionItems);
          setParsedItems(distributed);
          setActiveStep('preview');
        } else {
          setErrorMsg('No delivery rows were found in this PDF. Please verify the file or paste rows below.');
        }
      } catch (err: any) {
        setErrorMsg(`PDF Extraction Error: ${err?.message || 'Could not parse PDF'}`);
      } finally {
        setIsExtractingPdf(false);
        e.target.value = '';
      }
      return;
    }

    if (isImage) {
      setIsExtractingPdf(true);
      try {
        const imgPart = await fileToImagePart(file);
        const visionItems = await parseManifestWithVision([imgPart]);
        if (visionItems.length > 0) {
          const distributed = distributeRoutes(visionItems);
          setParsedItems(distributed);
          setActiveStep('preview');
        } else {
          setErrorMsg('No delivery rows were found in this image. Please try a clearer scan.');
        }
      } catch (err: any) {
        setErrorMsg(`Image Extraction Error: ${err?.message || 'Could not parse manifest image'}`);
      } finally {
        setIsExtractingPdf(false);
        e.target.value = '';
      }
      return;
    }

    // CSV / JSON / TXT reading
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        setPasteContent(text);
        setErrorMsg(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Parse CSV, TSV, PDF text or JSON data
  const handleParseAndDistribute = () => {
    if (!pasteContent.trim()) {
      setErrorMsg('Please paste text or upload a PDF / Image / CSV / JSON file to proceed.');
      return;
    }

    try {
      const rawItems = parseRawTextToItems(pasteContent);
      if (rawItems.length === 0) {
        throw new Error('No valid delivery items could be parsed. Please check structure or use the template.');
      }

      const distributed = distributeRoutes(rawItems);
      setParsedItems(distributed);
      setErrorMsg(null);
      setActiveStep('preview');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to parse format.');
    }
  };

  // Re-distribute with current strategy
  const handleReDistribute = () => {
    const reDistributed = distributeRoutes(parsedItems);
    setParsedItems(reDistributed);
  };

  // Update single assignment or category manually in preview
  const handleUpdateItemField = (
    index: number,
    field: 'assignedDriverId' | 'assignedStaffId' | 'category',
    value: string
  ) => {
    setParsedItems((prev) =>
      prev.map((item, idx) => {
        if (idx === index) {
          return { ...item, [field]: value };
        }
        return item;
      })
    );
  };

  // Final confirmation: Convert parsed items into DeliveryRoute objects and commit
  const handleImportConfirmed = () => {
    const finalRoutes: DeliveryRoute[] = parsedItems.map((item, idx) => {
      const driverObj = teamMembers.find((m) => m.id === item.assignedDriverId);
      const staffObj = teamMembers.find((m) => m.id === item.assignedStaffId);
      const baseNote = `IMPORTED VIA AUTOMATED ROUTE DISTRIBUTION WIZARD${importedFileName ? ` (${importedFileName.toUpperCase()})` : ''}.`;
      const fullNotes = (item.notes ? `${baseNote} ${item.notes}` : baseNote).trim().toUpperCase();
      const rawVehicle =
        item.deliveryVehicle ||
        detectedFormHeader?.deliveryVan?.trim() ||
        driverObj?.vehicleAssigned ||
        '';

      return {
        id: `route-imported-${Date.now()}-${idx}`,
        category: item.category,
        deliveryVehicle: rawVehicle ? rawVehicle.trim().toUpperCase() : undefined,
        assignedDriverId: item.assignedDriverId,
        assignedDriverName: item.assignedDriverId ? (driverObj?.fullName || 'N/A').toUpperCase() : 'N/A',
        assignedStaffId: item.assignedStaffId,
        assignedStaffName: item.assignedStaffId ? (staffObj?.fullName || 'N/A').toUpperCase() : 'N/A',
        companyName: item.companyName.trim().toUpperCase(),
        purposeItemDescription: item.purposeItemDescription.trim().toUpperCase(),
        docType: item.docType,
        docNumber: item.docNumber === 'N/A' ? '' : item.docNumber.trim().toUpperCase(),
        documents:
          item.documents && item.documents.length > 0
            ? item.documents.map((d) => ({ ...d, docNumber: (d.docNumber || '').trim().toUpperCase() }))
            : undefined,
        orderType: item.orderType,
        orderNumber: item.orderNumber.trim().toUpperCase(),
        receivedReleasedBy: (item.receivedReleasedBy || '').trim().toUpperCase(),
        remarks: item.remarks,
        delayedReason: item.delayedReason ? item.delayedReason.trim().toUpperCase() : undefined,
        driverTimeIn: (item.driverTimeIn || '').trim().toUpperCase(),
        driverTimeOut: (item.driverTimeOut || '').trim().toUpperCase(),
        staffTimeIn: '',
        staffTimeOut: '',
        deliveryPictures: [],
        uploadedDocuments: [],
        kmBattType: 'KM',
        kmBattValue: (item.kmBattValue || '').trim().toUpperCase(),
        kmReading: (item.kmBattValue || '').trim().toUpperCase(),
        scheduleDate: item.scheduleDate,
        address: (item.address || '').trim().toUpperCase(),
        notes: fullNotes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });

    onImportRoutes(finalRoutes);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#10141D] border border-white/[0.09] rounded-xl max-w-4xl w-full p-6 shadow-2xl my-6 text-slate-100 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.07] shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400">
              <Shuffle className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-white tracking-tight">
                  Import &amp; Auto-Distribute Delivery Routes
                </h2>
                <span className="text-[10px] font-semibold bg-rose-500/10 text-rose-300 border border-rose-500/25 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <FileText className="h-3 w-3" />
                  PDF, CSV &amp; JSON Supported
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Upload a <strong className="text-slate-200">PDF Manifest / Invoices</strong>, or CSV/JSON to automatically parse and distribute routes across drivers and staff.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.05] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="py-4 overflow-y-auto space-y-4 flex-1 text-xs">
          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-lg text-rose-300 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="flex-1">{errorMsg}</div>
            </div>
          )}

          {isExtractingPdf && (
            <div className="p-4 bg-sky-500/10 border border-sky-500/25 rounded-lg text-sky-200 flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
              <div>
                <span className="font-semibold block">Extracting Text &amp; Table Rows from PDF...</span>
                <span className="text-[11px] text-slate-400">Analyzing document structure, columns, and line items.</span>
              </div>
            </div>
          )}

          {activeStep === 'upload' ? (
            /* STEP 1: IMPORT SOURCE */
            <div className="space-y-4">
              {/* Crew Selection for Auto-Distribution */}
              <div className="p-4 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-sky-400" />
                    <span className="font-semibold text-white text-xs">
                      1. Select Available Crew for Automatic Distribution
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {selectedDriverIds.length} Drivers &bull; {selectedStaffIds.length} Delivery Staff Selected
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Driver Pool */}
                  <div className="p-2.5 bg-[#10141D] rounded-lg border border-white/[0.07] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-sky-300">
                      <span className="tabular-nums">Available Drivers ({drivers.length})</span>
                      <button
                        type="button"
                        onClick={() => setSelectedDriverIds(drivers.map((d) => d.id))}
                        className="text-[10px] text-sky-400 hover:underline"
                      >
                        Select All
                      </button>
                    </div>
                    <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                      {drivers.map((d) => {
                        const isChecked = selectedDriverIds.includes(d.id);
                        return (
                          <label
                            key={d.id}
                            className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer text-xs transition-colors ${
                              isChecked ? 'bg-sky-500/15 text-white' : 'text-slate-400 hover:bg-[#171C28]'
                            }`}
                          >
                            <span className="truncate">{d.fullName} ({d.position})</span>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedDriverIds([...selectedDriverIds, d.id]);
                                } else {
                                  setSelectedDriverIds(selectedDriverIds.filter((id) => id !== d.id));
                                }
                              }}
                              className="rounded text-sky-500 focus:ring-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Staff Pool */}
                  <div className="p-2.5 bg-[#10141D] rounded-lg border border-white/[0.07] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-violet-300">
                      <span className="tabular-nums">Available Delivery Staff ({deliveryStaff.length})</span>
                      <button
                        type="button"
                        onClick={() => setSelectedStaffIds(deliveryStaff.map((s) => s.id))}
                        className="text-[10px] text-violet-400 hover:underline"
                      >
                        Select All
                      </button>
                    </div>
                    <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                      {deliveryStaff.map((s) => {
                        const isChecked = selectedStaffIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer text-xs transition-colors ${
                              isChecked ? 'bg-violet-500/15 text-white' : 'text-slate-400 hover:bg-[#171C28]'
                            }`}
                          >
                            <span className="truncate">{s.fullName} ({s.position})</span>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedStaffIds([...selectedStaffIds, s.id]);
                                } else {
                                  setSelectedStaffIds(selectedStaffIds.filter((id) => id !== s.id));
                                }
                              }}
                              className="rounded text-violet-500 focus:ring-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Strategy Switcher */}
                <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-xs">
                  <span className="text-slate-400 font-medium">Distribution Algorithm:</span>
                  <div className="flex items-center gap-3 text-slate-200">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="distStrategy"
                        value="round-robin"
                        checked={distributionStrategy === 'round-robin'}
                        onChange={() => setDistributionStrategy('round-robin')}
                        className="text-sky-500"
                      />
                      <span>Balanced Round-Robin</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="distStrategy"
                        value="paired"
                        checked={distributionStrategy === 'paired'}
                        onChange={() => setDistributionStrategy('paired')}
                        className="text-sky-500"
                      />
                      <span>Fixed Driver-Staff Pairs</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Data Input Section */}
              <div className="p-4 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="font-semibold text-white text-xs flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-sky-400" />
                    2. Import Data (Upload PDF / CSV / JSON or Paste Below)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadSampleBatch}
                      className="px-2.5 py-1 rounded-md bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-sky-300 font-semibold text-[11px] transition-colors"
                    >
                      Fill Sample Data
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="px-2.5 py-1 rounded-md bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-300 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                    >
                      <Download className="h-3 w-3" />
                      <span>CSV Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSamplePdf}
                      className="px-2.5 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                      title="Download a test PDF manifest to test importing PDF files"
                    >
                      <FileText className="h-3 w-3" />
                      <span>Sample PDF</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={7}
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                  placeholder={`Company Name, Purpose Item Description, Doc Type (DR/SI/CR/RR/RC/LAF/AR/POR/SAR), Doc Number, Order Type (PO/SO), Order Number, Address, Schedule Date\nExample:\nApex Engineering, 10 Crates Ball Bearings, DR, 4190, PO, 84920, Laguna Techno Park, 2026-11-08`}
                  className="w-full px-3 py-2.5 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-mono text-xs placeholder-slate-600 focus:outline-none focus:border-sky-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    {/* PDF / Scanned Form Uploader */}
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer transition-colors">
                      <FileText className="h-3.5 w-3.5" />
                      <span>Upload PDF / Scanned Form</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf,image/*"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                    </label>

                    {/* CSV / JSON Uploader */}
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-[#1E2535] text-slate-200 text-xs font-semibold cursor-pointer border border-white/[0.08] transition-colors">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-sky-400" />
                      <span>Upload CSV / JSON</span>
                      <input
                        type="file"
                        accept=".csv,.txt,.json,.tsv"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                    </label>
                  </div>

                  <span className="text-[11px] text-slate-400">
                    Supports digital &amp; scanned PDF forms, photos, CSV, or JSON
                  </span>
                </div>
              </div>
            </div>
          ) : (
            /* STEP 2: PREVIEW AND RE-DISTRIBUTE */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-3.5 bg-[#0C0F16] rounded-xl border border-white/[0.07] gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="font-semibold text-sm text-white tabular-nums">
                      {parsedItems.length} Deliveries Parsed &amp; Distributed
                    </span>
                    {detectedFormHeader && (detectedFormHeader.driverName || detectedFormHeader.deliveryVan || detectedFormHeader.scheduleDate) && (
                      <span className="text-[10px] font-medium bg-sky-500/10 text-sky-300 border border-sky-500/25 px-2 py-0.5 rounded-md tabular-nums">
                        {[
                          detectedFormHeader.scheduleDate ? `Date: ${detectedFormHeader.scheduleDate}` : '',
                          detectedFormHeader.driverName ? `Form Driver: ${detectedFormHeader.driverName}` : '',
                          detectedFormHeader.deliveryVan ? `Van: ${detectedFormHeader.deliveryVan}` : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Review assigned Drivers &amp; Delivery Staff below before scheduling. You can re-roll or manually adjust any line.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleReDistribute}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#171C28] hover:bg-[#1E2535] text-slate-200 rounded-lg text-xs font-semibold border border-white/[0.08] transition-colors"
                    title="Re-run auto distribution algorithm"
                  >
                    <RefreshCw className="h-3 w-3" /> Re-Distribute
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveStep('upload')}
                    className="px-3 py-1.5 bg-[#171C28] hover:bg-[#1E2535] text-slate-200 rounded-lg text-xs font-semibold border border-white/[0.08] transition-colors"
                  >
                    Edit Source
                  </button>
                </div>
              </div>

              {/* Workload distribution summary chips */}
              <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                <span className="font-semibold text-slate-400 text-[11px] uppercase tracking-wider block mb-2">
                  Workload Breakdown Across Assigned Drivers:
                </span>
                <div className="flex flex-wrap gap-2">
                  {drivers.map((d) => {
                    const count = workloadCounts[d.id] || 0;
                    return (
                      <div
                        key={d.id}
                        className={`px-2.5 py-1 rounded-md border text-xs flex items-center gap-1.5 tabular-nums ${
                          count > 0
                            ? 'bg-sky-500/10 border-sky-500/25 text-sky-200 font-medium'
                            : 'bg-[#10141D] border-white/[0.06] text-slate-500'
                        }`}
                      >
                        <span>{d.fullName}:</span>
                        <strong className="text-white font-semibold">{count} deliveries</strong>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Table Preview */}
              <div className="border border-white/[0.07] rounded-xl overflow-hidden max-h-72 overflow-y-auto bg-[#0C0F16]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#0C0F16] text-slate-400 font-semibold border-b border-white/[0.07] sticky top-0 z-10">
                      <th className="p-2.5 text-center">#</th>
                      <th className="p-2.5 min-w-[150px]">Company Name</th>
                      <th className="p-2.5 min-w-[170px]">Item Description</th>
                      <th className="p-2.5">Doc #</th>
                      <th className="p-2.5">PO/SO #</th>
                      <th className="p-2.5 min-w-[150px] bg-sky-500/[0.06] text-sky-300">Assigned Driver</th>
                      <th className="p-2.5 min-w-[150px] bg-violet-500/[0.06] text-violet-300">Assigned Staff</th>
                      <th className="p-2.5 min-w-[155px] text-indigo-300">Category</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] bg-[#10141D]">
                    {parsedItems.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-[#171C28]/70 transition-colors">
                        <td className="p-2.5 text-center font-semibold text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="p-2.5 font-semibold text-white">{item.companyName}</td>
                        <td className="p-2.5 text-slate-300 max-w-[180px] truncate">
                          {item.purposeItemDescription}
                        </td>
                        <td className="p-2.5 font-mono text-sky-400 tabular-nums">
                          {item.documents && item.documents.length > 0 ? (
                            <div className="space-y-0.5">
                              {item.documents.map((d, dIdx) => (
                                <div key={dIdx}>
                                  {d.docType === 'NO DOCS'
                                    ? d.docNumber && d.docNumber !== 'N/A'
                                      ? `NO DOCS · ${d.docNumber}`
                                      : 'NO DOCS'
                                    : `${d.docType} #${d.docNumber}`}
                                </div>
                              ))}
                            </div>
                          ) : item.docType === 'NO DOCS' ? (
                            <span className="text-slate-300">
                              {item.docNumber && item.docNumber !== 'N/A'
                                ? `NO DOCS · ${item.docNumber}`
                                : 'NO DOCS'}
                            </span>
                          ) : item.docNumber && item.docNumber !== 'N/A' ? (
                            `${item.docType} #${item.docNumber}`
                          ) : (
                            <span className="text-slate-500">N/A</span>
                          )}
                        </td>
                        <td className="p-2.5 font-mono text-slate-300 tabular-nums">
                          {item.orderNumber && item.orderNumber !== 'N/A'
                            ? `${item.orderType} #${item.orderNumber}`
                            : 'N/A'}
                        </td>
                        {/* Driver Selector Override */}
                        <td className="p-2 bg-sky-500/[0.04]">
                          <select
                            value={item.assignedDriverId}
                            onChange={(e) =>
                              handleUpdateItemField(idx, 'assignedDriverId', e.target.value)
                            }
                            className="w-full px-2 py-1 bg-[#0C0F16] border border-white/[0.1] rounded-md text-white font-medium focus:outline-none focus:border-sky-500"
                          >
                            <option value="">N/A (No Driver)</option>
                            {teamMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName} ({m.position})
                              </option>
                            ))}
                          </select>
                        </td>
                        {/* Staff Selector Override */}
                        <td className="p-2 bg-violet-500/[0.04]">
                          <select
                            value={item.assignedStaffId}
                            onChange={(e) =>
                              handleUpdateItemField(idx, 'assignedStaffId', e.target.value)
                            }
                            className="w-full px-2 py-1 bg-[#0C0F16] border border-white/[0.1] rounded-md text-white font-medium focus:outline-none focus:border-sky-500"
                          >
                            <option value="">N/A (No Staff)</option>
                            {teamMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.fullName} ({m.position})
                              </option>
                            ))}
                          </select>
                        </td>
                        {/* Category Selector */}
                        <td className="p-2">
                          <select
                            value={item.category}
                            onChange={(e) =>
                              handleUpdateItemField(idx, 'category', e.target.value)
                            }
                            className="w-full px-2 py-1 bg-[#0C0F16] border border-white/[0.1] rounded-md text-indigo-300 font-semibold focus:outline-none focus:border-sky-500"
                          >
                            {ROUTE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2.5 font-semibold text-emerald-400">{item.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="pt-4 border-t border-white/[0.07] flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-400 tabular-nums">
            {activeStep === 'upload'
              ? 'Ready to parse text & PDF tables into schedule dispatch.'
              : `${parsedItems.length} items ready to be scheduled.`}
          </span>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] font-semibold transition-colors"
            >
              Cancel
            </button>

            {activeStep === 'upload' ? (
              <button
                type="button"
                onClick={handleParseAndDistribute}
                disabled={isExtractingPdf}
                className="flex items-center gap-1.5 px-5 py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors"
              >
                <span>Parse &amp; Distribute Routes</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleImportConfirmed}
                className="flex items-center gap-1.5 px-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold transition-colors tabular-nums"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Commit &amp; Schedule {parsedItems.length} Routes</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
