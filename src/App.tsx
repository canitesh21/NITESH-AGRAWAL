import React, { useState, useRef, useEffect } from 'react';
import { auth, db, googleProvider } from './firebase';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { collection, doc, setDoc, getDocs, deleteDoc, query, where } from 'firebase/firestore';
import {
  Upload,
  FileText,
  CheckCircle,
  AlertTriangle,
  Trash2,
  Edit3,
  Download,
  BarChart3,
  TrendingUp,
  Plus,
  RefreshCw,
  FileSpreadsheet,
  FileCode,
  Eye,
  Check,
  X,
  Layers,
  Building2,
  DollarSign,
  Calendar,
  ArrowRight,
  ShieldCheck,
  HelpCircle,
  Search,
  Filter,
  Camera
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line
} from 'recharts';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import 'jspdf-autotable';

interface LineItem {
  description: string;
  hsnSacCode: string;
  taxableValue: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

interface Invoice {
  id: string;
  fileName: string;
  supplierName: string;
  supplierGstin: string;
  customerName: string;
  customerGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  isTaxInvoice: boolean;
  placeOfSupply: string;
  currency: string;
  exchangeRate: number;
  category: string;
  lineItems: LineItem[];
  invoiceTotal: number;
  subTotal: number;
  totalTax: number;
  notes?: string;
  natureOfGoodsOrServices?: string;
  itcStatus?: 'Eligible' | 'Blocked';
  itcReason?: string;
  extractedAt: string;
  validationWarnings: string[];
  isValid: boolean;
  userId?: string;
}

interface UploadQueueItem {
  file: File;
  previewUrl?: string;
  status: 'queued' | 'extracting' | 'completed' | 'error';
  error?: string;
}

const GST_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#64748b'];

export default function App() {
  const [activeTab, setActiveTab] = useState<'upload' | 'invoices' | 'dashboard' | 'export'>('upload');
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editForm, setEditForm] = useState<Invoice | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);

  // Authentication & Firestore synchronization
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (firebaseUser) {
        try {
          const q = query(collection(db, 'invoices'), where('userId', '==', firebaseUser.uid));
          const querySnapshot = await getDocs(q);
          const loadedInvoices: Invoice[] = [];
          querySnapshot.forEach((docSnap) => {
            loadedInvoices.push(docSnap.data() as Invoice);
          });
          if (loadedInvoices.length > 0) {
            setInvoices(loadedInvoices);
          }
        } catch (err) {
          console.error('Failed to load invoices from Firestore:', err);
        }
      } else {
        setInvoices([]);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      console.error('Sign in error:', err);
      alert('Sign in failed: ' + err.message);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setInvoices([]);
    } catch (err: any) {
      console.error('Sign out error:', err);
    }
  };

  const startCamera = async () => {
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      mediaStreamRef.current = stream;
      setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
        }
      }, 100);
    } catch (err: any) {
      console.error('Camera access error:', err);
      setIsCameraOpen(false);
      if (nativeCameraInputRef.current) {
        nativeCameraInputRef.current.click();
      } else {
        alert('Unable to open camera. Please use file upload.');
      }
    }
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsCameraOpen(false);
  };

  const capturePhoto = () => {
    if (!cameraVideoRef.current) return;
    const video = cameraVideoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (blob) {
        const file = new File([blob], `camera_invoice_${Date.now()}.jpg`, { type: 'image/jpeg' });
        handleFilesSelected([file]);
        stopCamera();
      }
    }, 'image/jpeg', 0.9);
  };

  // Handle files selection
  const handleFilesSelected = (files: FileList | File[]) => {
    const newItems: UploadQueueItem[] = Array.from(files).map((file) => ({
      file,
      status: 'queued',
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
    }));
    setUploadQueue((prev) => [...prev, ...newItems]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  const removeQueueItem = (index: number) => {
    setUploadQueue((prev) => prev.filter((_, i) => i !== index));
  };

  const clearQueue = () => {
    setUploadQueue([]);
  };

  // Start Extraction process for queued files
  const startExtraction = async () => {
    if (uploadQueue.length === 0) return;
    setIsExtracting(true);

    const updatedQueue = [...uploadQueue];
    const newlyExtracted: Invoice[] = [];

    for (let i = 0; i < updatedQueue.length; i++) {
      if (updatedQueue[i].status === 'completed') continue;

      updatedQueue[i].status = 'extracting';
      setUploadQueue([...updatedQueue]);

      try {
        const formData = new FormData();
        formData.append('invoice', updatedQueue[i].file);

        const res = await fetch('/api/extract-invoice', {
          method: 'POST',
          body: formData
        });

        const responseText = await res.text();
        let data: any;
        try {
          data = JSON.parse(responseText);
        } catch (e) {
          throw new Error(`Server error (${res.status}): ${responseText.slice(0, 150)}`);
        }

        if (!res.ok) {
          throw new Error(data.error || `Server error (${res.status})`);
        }

        const invoiceData: Invoice = {
          ...data,
          userId: user ? user.uid : 'anonymous'
        };

        if (user) {
          try {
            await setDoc(doc(db, 'invoices', invoiceData.id), invoiceData);
          } catch (dbErr) {
            console.error('Firestore save error:', dbErr);
          }
        }

        updatedQueue[i].status = 'completed';
        newlyExtracted.push(invoiceData);
      } catch (err: any) {
        console.error('Extraction error:', err);
        updatedQueue[i].status = 'error';
        updatedQueue[i].error = err.message || 'Extraction failed';
      }
      setUploadQueue([...updatedQueue]);
    }

    if (newlyExtracted.length > 0) {
      setInvoices((prev) => [...prev, ...newlyExtracted]);
      setActiveTab('invoices');
    }
    setIsExtracting(false);
  };

  // Delete invoice
  const deleteInvoice = async (id: string) => {
    setInvoices((prev) => prev.filter((inv) => inv.id !== id));
    if (selectedInvoice?.id === id) {
      setSelectedInvoice(null);
      setIsEditing(false);
    }
    if (user) {
      try {
        await deleteDoc(doc(db, 'invoices', id));
      } catch (err) {
        console.error('Firestore delete error:', err);
      }
    }
  };

  // Save edited invoice
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm) return;

    let sub = 0;
    let tax = 0;
    editForm.lineItems.forEach((li) => {
      sub += Number(li.taxableValue) || 0;
      tax += (Number(li.cgst) || 0) + (Number(li.sgst) || 0) + (Number(li.igst) || 0);
    });

    const updated = {
      ...editForm,
      subTotal: sub,
      totalTax: tax,
      invoiceTotal: sub + tax,
      isValid: editForm.validationWarnings.length === 0,
      userId: user ? user.uid : 'anonymous'
    };

    setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
    setSelectedInvoice(updated);
    setIsEditing(false);

    if (user) {
      try {
        await setDoc(doc(db, 'invoices', updated.id), updated);
      } catch (err) {
        console.error('Firestore update error:', err);
      }
    }
  };

  // Export to Excel (Tally & Zoho compatible format)
  const exportToExcel = () => {
    if (invoices.length === 0) return;

    const flatRows: any[] = [];
    invoices.forEach((inv) => {
      inv.lineItems.forEach((li, idx) => {
        flatRows.push({
          'Voucher Type': inv.isTaxInvoice ? 'Tax Invoice' : 'Bill of Supply',
          'Invoice No': inv.invoiceNumber,
          'Invoice Date': inv.invoiceDate,
          'Supplier Name': inv.supplierName,
          'Supplier GSTIN': inv.supplierGstin,
          'Customer Name': inv.customerName,
          'Customer GSTIN': inv.customerGstin,
          'Place of Supply': inv.placeOfSupply,
          'Category': inv.category,
          'Item No': idx + 1,
          'Item Description': li.description,
          'HSN / SAC': li.hsnSacCode,
          'Taxable Value (INR)': (li.taxableValue * (inv.exchangeRate || 1)).toFixed(2),
          'GST Rate (%)': li.gstRate,
          'CGST (INR)': (li.cgst * (inv.exchangeRate || 1)).toFixed(2),
          'SGST/UTGST (INR)': (li.sgst * (inv.exchangeRate || 1)).toFixed(2),
          'IGST (INR)': (li.igst * (inv.exchangeRate || 1)).toFixed(2),
          'Line Total (INR)': ((li.taxableValue + li.cgst + li.sgst + li.igst) * (inv.exchangeRate || 1)).toFixed(2),
          'Currency': inv.currency || 'INR',
          'Exchange Rate': inv.exchangeRate || 1,
          'Invoice Grand Total (INR)': (inv.invoiceTotal * (inv.exchangeRate || 1)).toFixed(2),
          'Nature of Goods/Services': inv.natureOfGoodsOrServices || 'N/A',
          'ITC Status': inv.itcStatus || 'Eligible',
          'ITC Reason': inv.itcReason || 'Eligible under CGST Sec 16',
          'Validation Status': inv.isValid ? 'Valid' : 'Warnings Found',
          'Warnings': inv.validationWarnings.join('; ')
        });
      });
    });

    const worksheet = XLSX.utils.json_to_sheet(flatRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'GST Invoices Register');

    const summaryData = invoices.map((inv) => ({
      'Invoice No': inv.invoiceNumber,
      'Date': inv.invoiceDate,
      'Supplier': inv.supplierName,
      'GSTIN': inv.supplierGstin,
      'Place of Supply': inv.placeOfSupply,
      'Subtotal': (inv.subTotal * (inv.exchangeRate || 1)).toFixed(2),
      'Total Tax': (inv.totalTax * (inv.exchangeRate || 1)).toFixed(2),
      'Grand Total (INR)': (inv.invoiceTotal * (inv.exchangeRate || 1)).toFixed(2),
      'Currency': inv.currency || 'INR',
      'ITC Status': inv.itcStatus || 'Eligible'
    }));
    const summarySheet = XLSX.utils.json_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Invoice Summary');

    XLSX.writeFile(workbook, `GST_Invoice_Processing_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Export to CSV
  const exportToCSV = () => {
    if (invoices.length === 0) return;
    const flatRows: any[] = [];
    invoices.forEach((inv) => {
      inv.lineItems.forEach((li) => {
        flatRows.push({
          InvoiceNo: inv.invoiceNumber,
          Date: inv.invoiceDate,
          Supplier: inv.supplierName,
          SupplierGSTIN: inv.supplierGstin,
          Description: li.description,
          HSNSAC: li.hsnSacCode,
          TaxableValue: li.taxableValue,
          GSTRate: li.gstRate,
          CGST: li.cgst,
          SGST: li.sgst,
          IGST: li.igst,
          ITCStatus: inv.itcStatus || 'Eligible',
          Total: (Number(li.taxableValue) || 0) + (Number(li.cgst) || 0) + (Number(li.sgst) || 0) + (Number(li.igst) || 0)
        });
      });
    });
    const worksheet = XLSX.utils.json_to_sheet(flatRows);
    const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `GST_Invoices_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export PDF Summary Report
  const exportToPDF = () => {
    if (invoices.length === 0) return;
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('Invoice Processing Tool (IPT) - GST Report', 14, 20);
    doc.setFontSize(11);
    doc.text(`Generated on: ${new Date().toLocaleDateString()} | Total Invoices: ${invoices.length}`, 14, 28);

    const totalSpend = invoices.reduce((acc, inv) => acc + (inv.invoiceTotal * (inv.exchangeRate || 1)), 0);
    const totalTaxSum = invoices.reduce((acc, inv) => acc + (inv.totalTax * (inv.exchangeRate || 1)), 0);

    doc.text(`Total Spend: Rs. ${totalSpend.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, 14, 36);
    doc.text(`Total GST Claimable: Rs. ${totalTaxSum.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, 14, 42);

    const tableColumn = ['Inv #', 'Date', 'Supplier', 'GSTIN', 'ITC', 'Taxable (Rs.)', 'GST (Rs.)', 'Total (Rs.)'];
    const tableRows = invoices.map((inv) => {
      const ex = inv.exchangeRate || 1;
      return [
        inv.invoiceNumber,
        inv.invoiceDate,
        inv.supplierName,
        inv.supplierGstin || 'N/A',
        inv.itcStatus || 'Eligible',
        (inv.subTotal * ex).toFixed(2),
        (inv.totalTax * ex).toFixed(2),
        (inv.invoiceTotal * ex).toFixed(2)
      ];
    });

    (doc as any).autoTable({
      head: [tableColumn],
      body: tableRows,
      startY: 50,
      theme: 'grid',
      headStyles: { fillColor: [41, 128, 185] },
      styles: { fontSize: 8 }
    });

    doc.save(`GST_Invoice_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  // Analytics & Dashboard data calculations
  const totalInvoicesCount = invoices.length;
  const totalSpendINR = invoices.reduce((acc, inv) => acc + (inv.invoiceTotal * (inv.exchangeRate || 1)), 0);
  const totalTaxINR = invoices.reduce((acc, inv) => acc + (inv.totalTax * (inv.exchangeRate || 1)), 0);
  const totalEligibleITC = invoices
    .filter((inv) => inv.itcStatus !== 'Blocked')
    .reduce((acc, inv) => acc + (inv.totalTax * (inv.exchangeRate || 1)), 0);
  const totalBlockedITC = invoices
    .filter((inv) => inv.itcStatus === 'Blocked')
    .reduce((acc, inv) => acc + (inv.totalTax * (inv.exchangeRate || 1)), 0);
  const validInvoicesCount = invoices.filter((i) => i.isValid).length;

  // Category breakdown
  const categoryMap: { [key: string]: number } = {};
  invoices.forEach((inv) => {
    const cat = inv.category || 'Others';
    const val = inv.invoiceTotal * (inv.exchangeRate || 1);
    categoryMap[cat] = (categoryMap[cat] || 0) + val;
  });
  const categoryChartData = Object.keys(categoryMap).map((cat) => ({
    name: cat,
    amount: Math.round(categoryMap[cat])
  }));

  // GST Rate distribution breakdown
  const gstRateMap: { [key: string]: number } = {};
  invoices.forEach((inv) => {
    inv.lineItems.forEach((li) => {
      const rateKey = `${li.gstRate}% GST`;
      const taxAmt = ((li.cgst + li.sgst + li.igst) * (inv.exchangeRate || 1));
      gstRateMap[rateKey] = (gstRateMap[rateKey] || 0) + taxAmt;
    });
  });
  const gstRateChartData = Object.keys(gstRateMap).map((rate) => ({
    name: rate,
    tax: Math.round(gstRateMap[rate])
  }));

  // Monthly trends
  const monthlyMap: { [key: string]: number } = {};
  invoices.forEach((inv) => {
    const month = inv.invoiceDate ? inv.invoiceDate.slice(0, 7) : 'Unknown';
    const val = inv.invoiceTotal * (inv.exchangeRate || 1);
    monthlyMap[month] = (monthlyMap[month] || 0) + val;
  });
  const monthlyChartData = Object.keys(monthlyMap)
    .sort()
    .map((m) => ({
      month: m,
      spend: Math.round(monthlyMap[m])
    }));

  const filteredInvoices = invoices.filter((inv) => {
    const matchesSearch =
      inv.supplierName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.invoiceNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (inv.supplierGstin && inv.supplierGstin.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCat = categoryFilter === 'all' || inv.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans">
      {/* Top Navigation Bar */}
      <header className="bg-slate-800 border-b border-slate-700 px-6 py-4 flex items-center justify-between sticky top-0 z-30 shadow-md">
        <div className="flex items-center space-x-3">
          <div className="bg-blue-600 p-2.5 rounded-xl text-white shadow-lg shadow-blue-500/30">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              Invoice Processing Tool <span className="text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full border border-blue-500/30">IPT v2.5</span>
            </h1>
            <p className="text-xs text-slate-400">Indian GST Invoice Extractor, Validator & Tally/Zoho Export</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center space-x-2 bg-slate-900 p-1 rounded-xl border border-slate-700">
            <button
              onClick={() => setActiveTab('upload')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'upload' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Upload className="w-4 h-4" /> Upload & Extract
              {uploadQueue.length > 0 && (
                <span className="bg-blue-400 text-slate-950 font-bold px-1.5 py-0.2 rounded-full text-xs">
                  {uploadQueue.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('invoices')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'invoices' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4" /> Invoices ({invoices.length})
            </button>
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'dashboard' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4" /> Dashboard
            </button>
            <button
              onClick={() => setActiveTab('export')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'export' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Download className="w-4 h-4" /> Export Center
            </button>
          </div>

          <div>
            {authLoading ? (
              <span className="text-xs text-slate-400">Loading...</span>
            ) : user ? (
              <div className="flex items-center gap-3 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-700">
                <span className="text-xs font-medium text-slate-200">{user.displayName || user.email}</span>
                <button
                  onClick={handleSignOut}
                  className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded-lg transition"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                onClick={handleGoogleSignIn}
                className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow transition flex items-center gap-2"
              >
                Sign In with Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6">
        {/* TAB 1: UPLOAD & EXTRACTION */}
        {activeTab === 'upload' && (
          <div className="space-y-6">
            <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-8 shadow-xl backdrop-blur-sm">
              <div className="max-w-2xl mx-auto text-center space-y-4">
                <div className="inline-flex p-4 bg-blue-500/10 text-blue-400 rounded-full border border-blue-500/20">
                  <Upload className="w-8 h-8" />
                </div>
                <h2 className="text-2xl font-bold text-white">Upload Indian GST Invoices</h2>
                <p className="text-sm text-slate-400">
                  Drag and drop PDF invoices or images (JPG/PNG), or click browse. Our AI engine extracts all supplier & customer GSTINs, line items, HSN/SAC codes, CGST, SGST, IGST, ITC eligibility, and computes totals for Tally and Zoho.
                </p>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-10 cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${
                    isDragging
                      ? 'border-blue-500 bg-blue-500/10'
                      : 'border-slate-600 hover:border-blue-500 bg-slate-900/50'
                  }`}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => e.target.files && handleFilesSelected(e.target.files)}
                    multiple
                    accept=".pdf,image/jpeg,image/png,image/jpg"
                    className="hidden"
                  />
                  <input
                    type="file"
                    ref={nativeCameraInputRef}
                    onChange={(e) => e.target.files && handleFilesSelected(e.target.files)}
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                  />
                  <div className="p-3 bg-slate-800 rounded-xl text-blue-400">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="font-medium text-slate-200">Click to browse or drag & drop files here</p>
                    <p className="text-xs text-slate-500 mt-1">Supports PDF, PNG, JPG (Multiple files allowed)</p>
                  </div>
                </div>

                <div className="flex justify-center pt-2">
                  <button
                    onClick={startCamera}
                    className="bg-slate-700 hover:bg-slate-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition shadow"
                  >
                    <Camera className="w-4 h-4 text-blue-400" /> Scan Invoice with Camera
                  </button>
                </div>
              </div>
            </div>

            {/* Upload Queue Section */}
            {uploadQueue.length > 0 && (
              <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white">Upload Queue</h3>
                    <span className="bg-slate-700 text-slate-300 text-xs px-2.5 py-0.5 rounded-full">
                      {uploadQueue.length} file(s)
                    </span>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={clearQueue}
                      className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg font-medium transition"
                    >
                      Clear All
                    </button>
                    <button
                      disabled={isExtracting}
                      onClick={startExtraction}
                      className={`px-5 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg transition ${
                        isExtracting
                          ? 'bg-blue-600/50 cursor-not-allowed text-white'
                          : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/20'
                      }`}
                    >
                      {isExtracting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" /> Extracting Invoices...
                        </>
                      ) : (
                        <>
                          <SparklesIcon className="w-4 h-4" /> Start Extraction
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {uploadQueue.map((item, idx) => (
                    <div
                      key={idx}
                      className="bg-slate-900 border border-slate-700 rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="p-2.5 bg-slate-800 rounded-lg text-blue-400 shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="overflow-hidden">
                          <p className="text-sm font-medium text-white truncate">{item.file.name}</p>
                          <p className="text-xs text-slate-400">{(item.file.size / 1024).toFixed(1)} KB</p>
                          {item.status === 'extracting' && (
                            <p className="text-xs text-blue-400 flex items-center gap-1 mt-1">
                              <RefreshCw className="w-3 h-3 animate-spin" /> Extracting data...
                            </p>
                          )}
                          {item.status === 'completed' && (
                            <p className="text-xs text-emerald-400 flex items-center gap-1 mt-1">
                              <CheckCircle className="w-3 h-3" /> Extracted successfully
                            </p>
                          )}
                          {item.status === 'error' && (
                            <p className="text-xs text-red-400 flex items-center gap-1 mt-1">
                              <AlertTriangle className="w-3 h-3" /> {item.error || 'Failed'}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={() => removeQueueItem(idx)}
                        className="text-slate-500 hover:text-red-400 p-1.5 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: INVOICES TABLE */}
        {activeTab === 'invoices' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-slate-800/80 border border-slate-700 p-4 rounded-2xl shadow-xl">
              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="relative flex-1 md:w-80">
                  <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search supplier, invoice #, GSTIN..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-4 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-slate-400" />
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="all">All Categories</option>
                    <option value="Software / IT">Software / IT</option>
                    <option value="Office Supplies">Office Supplies</option>
                    <option value="Travel & Transport">Travel & Transport</option>
                    <option value="Consulting">Consulting</option>
                    <option value="Raw Materials">Raw Materials</option>
                    <option value="Utilities">Utilities</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Others">Others</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={exportToExcel}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg shadow-emerald-600/20 transition"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Export Excel (Tally / Zoho)
                </button>
                <button
                  onClick={() => setActiveTab('upload')}
                  className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg shadow-blue-600/20 transition"
                >
                  <Plus className="w-4 h-4" /> Upload More
                </button>
              </div>
            </div>

            {filteredInvoices.length === 0 ? (
              <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-12 text-center space-y-4">
                <FileText className="w-12 h-12 text-slate-500 mx-auto" />
                <h3 className="text-lg font-bold text-white">No Invoices Found</h3>
                <p className="text-sm text-slate-400">Upload invoices in the 'Upload & Extract' tab to view them here.</p>
              </div>
            ) : (
              <div className="bg-slate-800/80 border border-slate-700 rounded-2xl shadow-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900/80 border-b border-slate-700 text-slate-400 text-xs uppercase tracking-wider">
                        <th className="p-4 font-semibold">Supplier Name & GSTIN</th>
                        <th className="p-4 font-semibold">Invoice # & Date</th>
                        <th className="p-4 font-semibold">Place of Supply</th>
                        <th className="p-4 font-semibold">ITC Status & Nature</th>
                        <th className="p-4 font-semibold">Category</th>
                        <th className="p-4 font-semibold text-right">Taxable (₹)</th>
                        <th className="p-4 font-semibold text-right">GST (₹)</th>
                        <th className="p-4 font-semibold text-right">Total (₹)</th>
                        <th className="p-4 font-semibold text-center">Status</th>
                        <th className="p-4 font-semibold text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700 text-sm">
                      {filteredInvoices.map((inv) => {
                        const ex = inv.exchangeRate || 1;
                        const subTotalINR = inv.subTotal * ex;
                        const taxTotalINR = inv.totalTax * ex;
                        const grandTotalINR = inv.invoiceTotal * ex;

                        return (
                          <tr key={inv.id} className="hover:bg-slate-750 transition">
                            <td className="p-4">
                              <p className="font-semibold text-white">{inv.supplierName}</p>
                              <p className="text-xs text-slate-400 font-mono">GSTIN: {inv.supplierGstin || 'N/A'}</p>
                            </td>
                            <td className="p-4">
                              <p className="font-medium text-slate-200">{inv.invoiceNumber}</p>
                              <p className="text-xs text-slate-400">{inv.invoiceDate}</p>
                            </td>
                            <td className="p-4 text-slate-300">{inv.placeOfSupply || 'N/A'}</td>
                            <td className="p-4">
                              {inv.itcStatus === 'Blocked' ? (
                                <span className="inline-flex items-center gap-1 bg-red-500/10 text-red-400 border border-red-500/30 text-xs px-2.5 py-0.5 rounded-full font-medium" title={inv.itcReason || 'Blocked under CGST Sec 17(5)'}>
                                  <X className="w-3.5 h-3.5" /> Blocked
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs px-2.5 py-0.5 rounded-full font-medium" title={inv.itcReason || 'Eligible under CGST Sec 16'}>
                                  <Check className="w-3.5 h-3.5" /> Eligible
                                </span>
                              )}
                              <p className="text-xs text-slate-400 truncate max-w-[140px] mt-0.5" title={inv.natureOfGoodsOrServices}>
                                {inv.natureOfGoodsOrServices || 'General Goods/Services'}
                              </p>
                            </td>
                            <td className="p-4">
                              <span className="bg-slate-700 text-slate-200 text-xs px-2.5 py-1 rounded-full">
                                {inv.category || 'Others'}
                              </span>
                            </td>
                            <td className="p-4 text-right font-mono text-slate-200">
                              ₹{subTotalINR.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-4 text-right font-mono text-emerald-400">
                              ₹{taxTotalINR.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-4 text-right font-mono font-bold text-white">
                              ₹{grandTotalINR.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-4 text-center">
                              {inv.isValid ? (
                                <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs px-2.5 py-0.5 rounded-full font-medium">
                                  <CheckCircle className="w-3.5 h-3.5" /> Valid
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs px-2.5 py-0.5 rounded-full font-medium" title={inv.validationWarnings.join(', ')}>
                                  <AlertTriangle className="w-3.5 h-3.5" /> {inv.validationWarnings.length} Warning(s)
                                </span>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  onClick={() => {
                                    setSelectedInvoice(inv);
                                    setEditForm(JSON.parse(JSON.stringify(inv)));
                                    setIsEditing(false);
                                  }}
                                  className="p-1.5 bg-slate-700 hover:bg-blue-600 text-slate-200 rounded-lg transition"
                                  title="View Details"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => deleteInvoice(inv.id)}
                                  className="p-1.5 bg-slate-700 hover:bg-red-600 text-slate-200 rounded-lg transition"
                                  title="Delete Invoice"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DASHBOARD & ANALYTICS */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-2">
                <p className="text-xs uppercase font-semibold text-slate-400">Total Invoices</p>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-3xl font-bold text-white">{totalInvoicesCount}</h3>
                  <span className="text-xs bg-blue-500/10 text-blue-400 px-2 py-0.5 rounded-full border border-blue-500/20">
                    {validInvoicesCount} Valid
                  </span>
                </div>
              </div>

              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-2">
                <p className="text-xs uppercase font-semibold text-slate-400">Total Spend (INR)</p>
                <h3 className="text-2xl font-bold text-white font-mono">
                  ₹{totalSpendINR.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </h3>
              </div>

              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-2">
                <p className="text-xs uppercase font-semibold text-slate-400">Eligible ITC (Sec 16)</p>
                <h3 className="text-2xl font-bold text-emerald-400 font-mono">
                  ₹{totalEligibleITC.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </h3>
              </div>

              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-2">
                <p className="text-xs uppercase font-semibold text-slate-400">Blocked ITC (Sec 17(5))</p>
                <h3 className="text-2xl font-bold text-red-400 font-mono">
                  ₹{totalBlockedITC.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </h3>
              </div>

              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-2">
                <p className="text-xs uppercase font-semibold text-slate-400">Compliance Rate</p>
                <h3 className="text-3xl font-bold text-blue-400">
                  {totalInvoicesCount > 0 ? Math.round((validInvoicesCount / totalInvoicesCount) * 100) : 0}%
                </h3>
              </div>
            </div>

            {/* ITC Portion Breakdown Card */}
            <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-white">Input Tax Credit (ITC) Eligibility Breakdown (CGST Act, 2017)</h3>
                  <p className="text-xs text-slate-400 mt-0.5">Portion of Eligible vs Blocked ITC across all processed invoices</p>
                </div>
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span> Eligible: ₹{totalEligibleITC.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </span>
                  <span className="flex items-center gap-1.5 text-red-400">
                    <span className="w-3 h-3 rounded-full bg-red-500 inline-block"></span> Blocked: ₹{totalBlockedITC.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="w-full bg-slate-900 rounded-full h-4 overflow-hidden flex border border-slate-700">
                <div
                  className="bg-emerald-500 transition-all duration-500"
                  style={{
                    width: `${totalTaxINR > 0 ? (totalEligibleITC / totalTaxINR) * 100 : 50}%`
                  }}
                  title={`Eligible ITC: ${totalTaxINR > 0 ? Math.round((totalEligibleITC / totalTaxINR) * 100) : 0}%`}
                ></div>
                <div
                  className="bg-red-500 transition-all duration-500"
                  style={{
                    width: `${totalTaxINR > 0 ? (totalBlockedITC / totalTaxINR) * 100 : 50}%`
                  }}
                  title={`Blocked ITC: ${totalTaxINR > 0 ? Math.round((totalBlockedITC / totalTaxINR) * 100) : 0}%`}
                ></div>
              </div>

              <div className="flex justify-between text-xs text-slate-400 font-medium">
                <span>Eligible Portion: {totalTaxINR > 0 ? ((totalEligibleITC / totalTaxINR) * 100).toFixed(1) : 0}%</span>
                <span>Blocked Portion (Sec 17(5)): {totalTaxINR > 0 ? ((totalBlockedITC / totalTaxINR) * 100).toFixed(1) : 0}%</span>
              </div>
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Category-wise Spend */}
              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-4">
                <h3 className="text-lg font-bold text-white">Expense-wise Spend (Category)</h3>
                <div className="h-72">
                  {categoryChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-500 text-sm">No data available</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={categoryChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                        <YAxis stroke="#94a3b8" fontSize={12} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px' }}
                        />
                        <Bar dataKey="amount" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* GST Distribution by Rate */}
              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-4">
                <h3 className="text-lg font-bold text-white">GST Distribution by Rate (ITC)</h3>
                <div className="h-72">
                  {gstRateChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-500 text-sm">No data available</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={gstRateChartData}
                          dataKey="tax"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={80}
                          label
                        >
                          {gstRateChartData.map((_, index) => (
                            <Cell key={`cell-${index}`} fill={GST_COLORS[index % GST_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px' }}
                        />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* Monthly Trends */}
              <div className="bg-slate-800/80 border border-slate-700 p-6 rounded-2xl shadow-xl space-y-4 lg:col-span-2">
                <h3 className="text-lg font-bold text-white">Monthly Spend Trends</h3>
                <div className="h-72">
                  {monthlyChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-500 text-sm">No data available</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={monthlyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="month" stroke="#94a3b8" fontSize={12} />
                        <YAxis stroke="#94a3b8" fontSize={12} />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px' }}
                        />
                        <Line type="monotone" dataKey="spend" stroke="#10b981" strokeWidth={3} dot={{ r: 6 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: EXPORT CENTER */}
        {activeTab === 'export' && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-8 shadow-xl space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-white">Export Center</h2>
                <p className="text-sm text-slate-400 mt-1">
                  Export processed Indian GST invoice data formatted for Tally ERP/Prime, Zoho Books, Marg ERP, Excel, CSV, or PDF summary.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div
                  onClick={exportToExcel}
                  className="bg-slate-900 border border-slate-700 hover:border-emerald-500/50 p-6 rounded-2xl cursor-pointer transition flex flex-col items-center text-center space-y-3 group"
                >
                  <div className="p-4 bg-emerald-500/10 text-emerald-400 rounded-2xl group-hover:scale-110 transition">
                    <FileSpreadsheet className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white">Excel (XLSX)</h3>
                    <p className="text-xs text-slate-400 mt-1">Tally & Zoho compatible schema with line items & GST breakdown</p>
                  </div>
                </div>

                <div
                  onClick={exportToCSV}
                  className="bg-slate-900 border border-slate-700 hover:border-blue-500/50 p-6 rounded-2xl cursor-pointer transition flex flex-col items-center text-center space-y-3 group"
                >
                  <div className="p-4 bg-blue-500/10 text-blue-400 rounded-2xl group-hover:scale-110 transition">
                    <FileCode className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white">CSV Format</h3>
                    <p className="text-xs text-slate-400 mt-1">Standard comma separated values for custom ERP import</p>
                  </div>
                </div>

                <div
                  onClick={exportToPDF}
                  className="bg-slate-900 border border-slate-700 hover:border-purple-500/50 p-6 rounded-2xl cursor-pointer transition flex flex-col items-center text-center space-y-3 group"
                >
                  <div className="p-4 bg-purple-500/10 text-purple-400 rounded-2xl group-hover:scale-110 transition">
                    <FileText className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white">PDF Report</h3>
                    <p className="text-xs text-slate-400 mt-1">Professional auditor summary report with grand totals</p>
                  </div>
                </div>
              </div>

              <div className="bg-slate-900/60 border border-slate-700/80 rounded-xl p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Accounting Software Compatibility Note:</p>
                  <p>
                    The exported Excel file includes all mandatory columns required by Tally ERP (Voucher Type, Ledger Name, HSN/SAC, Taxable Value, CGST, SGST, IGST) and Zoho Books.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* INVOICE DETAILS & EDIT MODAL */}
      {selectedInvoice && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col">
            <div className="p-6 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-slate-900 z-10">
              <div>
                <h3 className="text-xl font-bold text-white flex items-center gap-2">
                  Invoice #{selectedInvoice.invoiceNumber}
                  {selectedInvoice.isTaxInvoice && (
                    <span className="text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full border border-blue-500/30">
                      Tax Invoice
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400">File: {selectedInvoice.fileName}</p>
              </div>

              <div className="flex items-center gap-3">
                {!isEditing ? (
                  <button
                    onClick={() => setIsEditing(true)}
                    className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Data
                  </button>
                ) : (
                  <button
                    onClick={handleSaveEdit}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Check className="w-3.5 h-3.5" /> Save Changes
                  </button>
                )}
                <button
                  onClick={() => setSelectedInvoice(null)}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Validation Warnings Alert */}
              {selectedInvoice.validationWarnings.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3 text-amber-300 text-sm">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Validation Warnings Detected:</p>
                    <ul className="list-disc list-inside text-xs space-y-0.5">
                      {selectedInvoice.validationWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {/* ITC Status & Reason Banner */}
              <div className={`border rounded-xl p-4 flex items-start gap-3 text-sm ${selectedInvoice.itcStatus === 'Blocked' ? 'bg-red-500/10 border-red-500/30 text-red-300' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'}`}>
                {selectedInvoice.itcStatus === 'Blocked' ? <X className="w-5 h-5 shrink-0 mt-0.5" /> : <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />}
                <div className="space-y-1">
                  <p className="font-semibold">ITC Status: {selectedInvoice.itcStatus || 'Eligible'} ({selectedInvoice.natureOfGoodsOrServices || 'General Goods/Services'})</p>
                  <p className="text-xs opacity-90">{selectedInvoice.itcReason || 'Eligible under CGST Act Section 16'}</p>
                </div>
              </div>

              {/* Main Info Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-800/50 border border-slate-800 p-4 rounded-xl">
                <div>
                  <p className="text-xs text-slate-400 font-medium">Supplier Name</p>
                  <p className="text-sm font-bold text-white mt-0.5">{selectedInvoice.supplierName}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium">Supplier GSTIN</p>
                  <p className="text-sm font-mono font-bold text-blue-400 mt-0.5">{selectedInvoice.supplierGstin || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium">Place of Supply</p>
                  <p className="text-sm font-bold text-white mt-0.5">{selectedInvoice.placeOfSupply || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium">Customer Name</p>
                  <p className="text-sm font-bold text-white mt-0.5">{selectedInvoice.customerName || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium">Customer GSTIN</p>
                  <p className="text-sm font-mono font-bold text-blue-400 mt-0.5">{selectedInvoice.customerGstin || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium">Invoice Date</p>
                  <p className="text-sm font-bold text-white mt-0.5">{selectedInvoice.invoiceDate}</p>
                </div>
              </div>

              {/* Line Items Table */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider">Line Items & GST Breakdown</h4>
                <div className="border border-slate-800 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-slate-400 font-semibold uppercase">
                        <th className="p-3">Description</th>
                        <th className="p-3">HSN/SAC</th>
                        <th className="p-3 text-right">Taxable (₹)</th>
                        <th className="p-3 text-center">GST Rate</th>
                        <th className="p-3 text-right">CGST</th>
                        <th className="p-3 text-right">SGST</th>
                        <th className="p-3 text-right">IGST</th>
                        <th className="p-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {selectedInvoice.lineItems.map((li, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/50">
                          <td className="p-3 font-medium text-slate-200">{li.description}</td>
                          <td className="p-3 font-mono text-slate-400">{li.hsnSacCode || 'N/A'}</td>
                          <td className="p-3 text-right font-mono">₹{li.taxableValue?.toFixed(2)}</td>
                          <td className="p-3 text-center">
                            <span className="bg-slate-800 text-blue-400 px-2 py-0.5 rounded font-mono">
                              {li.gstRate}%
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono text-slate-300">₹{li.cgst?.toFixed(2)}</td>
                          <td className="p-3 text-right font-mono text-slate-300">₹{li.sgst?.toFixed(2)}</td>
                          <td className="p-3 text-right font-mono text-slate-300">₹{li.igst?.toFixed(2)}</td>
                          <td className="p-3 text-right font-mono font-bold text-white">
                            ₹{(li.taxableValue + li.cgst + li.sgst + li.igst)?.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals Summary */}
              <div className="flex justify-end pt-4 border-t border-slate-800">
                <div className="w-72 space-y-2 text-sm">
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal (Taxable):</span>
                    <span className="font-mono font-semibold text-white">₹{selectedInvoice.subTotal?.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Total GST Tax:</span>
                    <span className="font-mono font-semibold text-emerald-400">₹{selectedInvoice.totalTax?.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-bold text-white pt-2 border-t border-slate-800">
                    <span>Grand Total:</span>
                    <span className="font-mono text-blue-400">₹{selectedInvoice.invoiceTotal?.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Camera Capture Modal */}
      {isCameraOpen && (
        <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4">
          <div className="relative max-w-2xl w-full bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col items-center p-6 space-y-4">
            <div className="flex items-center justify-between w-full">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Camera className="w-5 h-5 text-blue-400" /> Capture Invoice Photo
              </h3>
              <button
                onClick={stopCamera}
                className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative w-full aspect-[4/3] bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
              <video
                ref={cameraVideoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={capturePhoto}
                className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-blue-600/30 transition"
              >
                <Camera className="w-5 h-5" /> Take Photo & Process
              </button>
              <button
                onClick={stopCamera}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-5 py-3 rounded-xl font-medium transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SparklesIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 Z" />
    </svg>
  );
}
