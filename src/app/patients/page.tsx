'use client';

import React, { useState, useEffect, type ChangeEvent, type FormEvent, useMemo, useCallback } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { addPatient, deletePatient, updatePatient, uploadPatientFile, deletePatientPhoto } from "@/services/patient-service";
import { updateTransaction, deleteTransaction, addTransaction } from "@/services/transaction-service";
import { useUser, useFirestore } from '@/firebase';
import { ClinicSetupAlert } from "@/components/ClinicSetupAlert";
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera } from '@capacitor/camera';
import { Filesystem } from '@capacitor/filesystem';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { DentalChart } from "@/components/dental-chart";
import { Alert, AlertTitle, AlertDescription as ShadAlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";


import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Loader2, Trash2, UserPlus, ServerCrash, Users, Pencil, Link2, X, MapPin, Search, Check, Edit, Save, CalendarIcon, Upload, BriefcaseMedical, Wallet, FileText, Printer, Percent, Camera, ImagePlus, Eye, Phone, Mail, MessageSquare, User, CheckCircle2, Circle, Activity, ChevronDown, ChevronUp, Clock, ClipboardList, Plus, MoreVertical, ArrowUpDown, History, PlusCircle } from "lucide-react";
import type { Patient, MarkedTooth, Procedure, ProcedureCategory, LinkedProcedure, Transaction, Prescription, PaymentMethod, TransactionCategory } from "@/types";
import { getPresetSubProcedures, reconcileSubProcedures } from "@/lib/procedure-presets";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";
import { format, subYears, differenceInYears } from "date-fns";
import { cn } from "@/lib/utils";
import { useFormDiscardGuard } from "@/components/ui/form-discard-warning";

const initialPatientData: Omit<Patient, 'id' | 'createdAt' | 'updatedAt' | 'photos' | 'videos' | 'linkedProcedures' | 'totalPaidOverride'> & { photos?: File[], videos?: File[] } = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  gender: "Other",
  contactNumber: "",
  whatsappId: "",
  email: "",
  address: "",
  occupation: "",
  bloodGroup: "",
  medicalHistory: "",
  dentalHistory: "",
  diagnosis: "",
  treatmentPlan: "",
  isConsult: false,
  consultLocation: "",
  markedTeeth: [],
  stagedObservations: [],
};




interface EditingProcedureState {
    patientId: string;
    procedureIndex: number;
}

const paymentMethodsList: PaymentMethod[] = ['Cash', 'Card', 'UPI', 'Bank Transfer', 'Other'];
const paymentCategoriesList: TransactionCategory[] = ['Procedure Payment', 'Consultation Fee', 'Lab Charges', 'Miscellaneous Income'];

type PatientSortOption = 'date-desc' | 'date-asc' | 'name-asc' | 'name-desc';

const sortLabels: Record<PatientSortOption, string> = {
  'date-desc': 'Date Added (Newest)',
  'date-asc': 'Date Added (Oldest)',
  'name-asc': 'Name (A to Z)',
  'name-desc': 'Name (Z to A)',
};

const getPatientTime = (p: Patient): number => {
  if (!p.createdAt) return 0;
  if (typeof (p.createdAt as any).toDate === 'function') {
    return (p.createdAt as any).toDate().getTime();
  }
  if (p.createdAt instanceof Date) {
    return p.createdAt.getTime();
  }
  const t = new Date(p.createdAt as any).getTime();
  return isNaN(t) ? 0 : t;
};


function isPatient(docData: any): docData is Omit<Patient, "id"> {
  return (
    "firstName" in docData &&
    "lastName" in docData &&
    "dateOfBirth" in docData &&
    "gender" in docData &&
    "contactNumber" in docData
  );
}

export default function PatientsPage() {
  const { user, clinicId, loading, clinicLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const noClinic = user && !clinicId && !loading && !clinicLoading;
  const [patients, setPatients] = useState<Patient[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState<Omit<Patient, 'id' | 'createdAt' | 'updatedAt' | 'photos' | 'videos' | 'linkedProcedures'> & { photos?: File[], videos?: File[] }>(initialPatientData);
  const [patientToDelete, setPatientToDelete] = useState<Patient | null>(null);
  const [editingPatientId, setEditingPatientId] = useState<string | null>(null);
  const [patientToLink, setPatientToLink] = useState<Patient | null>(null);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [proceduresToLink, setProceduresToLink] = useState<string[]>([]);
  const [toothNumberToLink, setToothNumberToLink] = useState('');
  const [quantityToLink, setQuantityToLink] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('primary');
  const [sortBy, setSortBy] = useState<PatientSortOption>('date-desc');
  const [editingProcedure, setEditingProcedure] = useState<EditingProcedureState | null>(null);
  const [age, setAge] = useState<number | string>('');

  const [discountPatient, setDiscountPatient] = useState<Patient | null>(null);
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('fixed');
  const [discountValueState, setDiscountValueState] = useState<string>('');
  const [isDiscountDialogOpen, setIsDiscountDialogOpen] = useState(false);

  // Payment Transaction States
  const [transactionToEdit, setTransactionToEdit] = useState<Transaction | null>(null);
  const [isEditTransactionOpen, setIsEditTransactionOpen] = useState(false);
  const [editAmount, setEditAmount] = useState<string>('');
  const [editPaymentDate, setEditPaymentDate] = useState<string>('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>('Cash');
  const [editCategory, setEditCategory] = useState<TransactionCategory>('Procedure Payment');
  const [editDescription, setEditDescription] = useState<string>('');
  const [isSubmittingTransaction, setIsSubmittingTransaction] = useState(false);

  const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);

  const [isRecordPaymentOpen, setIsRecordPaymentOpen] = useState(false);
  const [recordPaymentPatient, setRecordPaymentPatient] = useState<Patient | null>(null);
  const [recordAmount, setRecordAmount] = useState<string>('');
  const [recordPaymentDate, setRecordPaymentDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [recordPaymentMethod, setRecordPaymentMethod] = useState<PaymentMethod>('Cash');
  const [recordCategory, setRecordCategory] = useState<TransactionCategory>('Procedure Payment');
  const [recordDescription, setRecordDescription] = useState<string>('');

  // File Upload States
  const [pendingFiles, setPendingFiles] = useState<{ photos: File[], xrays: File[], scans: File[] }>({ photos: [], xrays: [], scans: [] });
  const [pendingUrls, setPendingUrls] = useState<{ photos: string[], xrays: string[], scans: string[] }>({ photos: [], xrays: [], scans: [] });
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [uploadingForPatientId, setUploadingForPatientId] = useState<string | null>(null);
  const [uploadingFileType, setUploadingFileType] = useState<'photos' | 'xrays' | 'scans' | null>(null);
  const [previewFile, setPreviewFile] = useState<{ url: string, type: 'photos' | 'xrays' | 'scans', index: number, patientId: string } | null>(null);
  const [expandedBillingProcs, setExpandedBillingProcs] = useState<Record<string, boolean>>({});
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [patientDetailTabs, setPatientDetailTabs] = useState<Record<string, string>>({});

  const formatSafeDate = (dateVal?: string | Date) => {
    if (!dateVal) return '';
    try {
      const d = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
      if (isNaN(d.getTime())) return String(dateVal);
      return format(d, 'dd MMM yyyy');
    } catch {
      return String(dateVal);
    }
  };

  const formatSafeDateTime = (dateVal?: string | Date) => {
    if (!dateVal) return '';
    try {
      const d = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
      if (isNaN(d.getTime())) return String(dateVal);
      return format(d, 'dd MMM yyyy, hh:mm a');
    } catch {
      return String(dateVal);
    }
  };

  const [subStepToDelete, setSubStepToDelete] = useState<{
    patient: Patient;
    procedureIndex: number;
    stepIndex: number;
    stepName: string;
    procedureName: string;
  } | null>(null);

  const confirmDeletePatientSubProcedure = async () => {
    if (!clinicId || !subStepToDelete) return;
    const { patient, procedureIndex, stepIndex, stepName } = subStepToDelete;
    const currentProcedures = patient.linkedProcedures || [];
    const targetProc = currentProcedures[procedureIndex];
    if (!targetProc) return;

    const currentSteps = reconcileSubProcedures(targetProc.subProcedures, targetProc.procedureName);
    const updatedSteps = currentSteps.map((step, idx) => {
      if (idx === stepIndex) {
        const { completedAt, ...rest } = step;
        return {
          ...rest,
          completed: false,
          isDeleted: true,
        };
      }
      return step;
    });

    const updatedProcedures = [...currentProcedures];
    updatedProcedures[procedureIndex] = {
      ...targetProc,
      subProcedures: updatedSteps,
    };

    const success = await updatePatient(clinicId, patient.id, { linkedProcedures: updatedProcedures });
    if (success) {
      toast({
        title: "Sub-procedure Deleted",
        description: `"${stepName}" removed from this patient's procedure.`,
      });
      setSubStepToDelete(null);
    } else {
      toast({
        title: "Delete Failed",
        description: "Could not delete sub-procedure.",
        variant: "destructive",
      });
    }
  };

  const handleTogglePatientSubProcedure = async (patient: Patient, procedureIndex: number, stepIndex: number) => {
    if (!clinicId) return;
    const currentProcedures = patient.linkedProcedures || [];
    const targetProc = currentProcedures[procedureIndex];
    if (!targetProc) return;

    const currentSteps = reconcileSubProcedures(targetProc.subProcedures, targetProc.procedureName);
    const updatedSteps = currentSteps.map((step, idx) => {
      if (idx !== stepIndex) return step;
      const nextCompleted = !step.completed;
      if (nextCompleted) {
        return {
          ...step,
          completed: true,
          completedAt: new Date().toISOString(),
        };
      } else {
        const { completedAt, ...rest } = step;
        return {
          ...rest,
          completed: false,
        };
      }
    });

    const updatedProcedures = [...currentProcedures];
    updatedProcedures[procedureIndex] = {
      ...targetProc,
      subProcedures: updatedSteps,
    };

    const success = await updatePatient(clinicId, patient.id, { linkedProcedures: updatedProcedures });
    if (success) {
      toast({
        title: "Sub-procedure Updated",
        description: `Updated status for "${currentSteps[stepIndex].name}".`,
      });
    } else {
      toast({
        title: "Update Failed",
        description: "Could not update sub-procedure status.",
        variant: "destructive",
      });
    }
  };

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>, fileType: 'photos' | 'xrays' | 'scans') => {
    const files = Array.from(e.target.files || []);
    const validFiles = files.filter(f => {
      if (f.size > 20 * 1024 * 1024) {
        toast({ title: 'File too large', description: `"${f.name}" exceeds the 20 MB limit.`, variant: 'destructive' });
        return false;
      }
      if (fileType !== 'scans' && !f.type.startsWith('image/') && !f.name.endsWith('.dicom')) {
        toast({ title: 'Invalid file', description: `"${f.name}" is not supported for this field.`, variant: 'destructive' });
        return false;
      }
      return true;
    });
    if (validFiles.length === 0) return;
    
    setPendingFiles(prev => ({ ...prev, [fileType]: [...prev[fileType], ...validFiles] }));
    const newUrls = validFiles.map(f => URL.createObjectURL(f));
    setPendingUrls(prev => ({ ...prev, [fileType]: [...prev[fileType], ...newUrls] }));
    if (e.target) e.target.value = '';
  };

  const removePendingFile = (index: number, fileType: 'photos' | 'xrays' | 'scans') => {
    URL.revokeObjectURL(pendingUrls[fileType][index]);
    setPendingFiles(prev => ({ ...prev, [fileType]: prev[fileType].filter((_, i) => i !== index) }));
    setPendingUrls(prev => ({ ...prev, [fileType]: prev[fileType].filter((_, i) => i !== index) }));
  };

  const handleDeleteExistingFile = async () => {
    if (!user || !clinicId || !previewFile) return;
    
    const { url, type, index, patientId } = previewFile;
    const patient = patients.find(p => p.id === patientId);
    if (!patient) return;

    const existingFiles = (patient[type] as string[] || []);
    const updatedFiles = existingFiles.filter((_, i) => i !== index);

    // Call service to delete from storage
    await deletePatientPhoto(url); 

    const success = await updatePatient(clinicId, patientId, { [type]: updatedFiles });
    if (success) {
        toast({ title: 'Photo Deleted', description: 'The photo has been removed.' });
        setPreviewFile(null); // Close the dialog
    } else {
        toast({ title: 'Delete Failed', variant: 'destructive' });
    }
  };

  const removeExistingFile = (index: number, fileType: 'photos' | 'xrays' | 'scans') => {
    setFormData(prev => ({
      ...prev,
      [fileType]: (prev[fileType] as string[] || []).filter((_, i) => i !== index),
    }));
  };

  const handleNativeFilePicker = async (context: 'form' | 'card', fileType: 'photos' | 'xrays' | 'scans', patientId?: string) => {
    if (!user || !clinicId) return;
    try {
      const images = await CapacitorCamera.pickImages({ quality: 90, limit: 5 });
      const fetchedFiles: File[] = [];
      for (let i = 0; i < images.photos.length; i++) {
        const photo = images.photos[i];
        let blob: Blob;
        try {
          if (photo.path) {
            const result = await Filesystem.readFile({ path: photo.path });
            const format = photo.format || 'jpeg';
            const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
            const fetchRes = await fetch(`data:${mimeType};base64,${result.data}`);
            blob = await fetchRes.blob();
          } else if (photo.webPath) {
            const response = await fetch(photo.webPath);
            blob = await response.blob();
          } else continue;
        } catch (e: any) { continue; }
        
        try {
          const file = new File([blob], `${fileType}_${Date.now()}_${i}.${photo.format || 'jpg'}`, { type: blob.type || 'image/jpeg' });
          fetchedFiles.push(file);
        } catch (e: any) {
          (blob as any).name = `${fileType}_${Date.now()}_${i}.${photo.format || 'jpg'}`;
          fetchedFiles.push(blob as any);
        }
      }

      if (fetchedFiles.length === 0) return;

      if (context === 'form') {
        setPendingFiles(prev => ({ ...prev, [fileType]: [...prev[fileType], ...fetchedFiles] }));
        const newUrls = fetchedFiles.map(f => URL.createObjectURL(f));
        setPendingUrls(prev => ({ ...prev, [fileType]: [...prev[fileType], ...newUrls] }));
      } else if (context === 'card' && patientId) {
        setUploadingForPatientId(patientId);
        setUploadingFileType(fileType);
        const existingPatient = patients.find(p => p.id === patientId);
        const existingFiles = (existingPatient?.[fileType] || []) as string[];
        const newUrls: string[] = [];

        try {
          for (const file of fetchedFiles) {
            const url = await uploadPatientFile(clinicId, patientId, file, user.uid, fileType);
            if (url) newUrls.push(url);
          }
          if (newUrls.length > 0) {
            await updatePatient(clinicId, patientId, { [fileType]: [...existingFiles, ...newUrls] });
            toast({ title: 'Files uploaded', description: `${newUrls.length} file(s) added.` });
          }
        } catch (error: any) {
          toast({ title: "Upload Failed", description: error.message || "Failed to upload file.", variant: "destructive" });
        } finally {
          setUploadingForPatientId(null);
          setUploadingFileType(null);
        }
      }
    } catch(err: any) {
      if (err.message && err.message.includes('User cancelled')) return;
      toast({ title: 'Camera Error', description: err.message, variant: 'destructive' });
    }
  };

  const handleCardFileSelect = async (e: ChangeEvent<HTMLInputElement>, fileType: 'photos' | 'xrays' | 'scans', patientId: string) => {
    if (!user || !clinicId) return;
    const files = Array.from(e.target.files || []);
    const validFiles = files.filter(f => {
      if (f.size > 20 * 1024 * 1024) {
        toast({ title: 'File too large', description: `"${f.name}" exceeds the 20 MB limit.`, variant: 'destructive' });
        return false;
      }
      if (fileType !== 'scans' && !f.type.startsWith('image/') && !f.name.endsWith('.dicom')) {
        toast({ title: 'Invalid file', description: `"${f.name}" is not supported for this field.`, variant: 'destructive' });
        return false;
      }
      return true;
    });
    if (validFiles.length === 0) return;

    setUploadingForPatientId(patientId);
    setUploadingFileType(fileType);
    const existingPatient = patients.find(p => p.id === patientId);
    const existingFiles = (existingPatient?.[fileType] || []) as string[];
    const newUrls: string[] = [];

    try {
      for (const file of validFiles) {
        const url = await uploadPatientFile(clinicId, patientId, file, user.uid, fileType);
        if (url) newUrls.push(url);
      }
      if (newUrls.length > 0) {
        await updatePatient(clinicId, patientId, { [fileType]: [...existingFiles, ...newUrls] });
        toast({ title: 'Files uploaded', description: `${newUrls.length} file(s) added.` });
      }
    } catch (error: any) {
      toast({ title: "Upload Failed", description: error.message || "Failed to upload file.", variant: "destructive" });
    } finally {
      setUploadingForPatientId(null);
      setUploadingFileType(null);
      if (e.target) e.target.value = '';
    }
  };


  const handleOpenDiscountDialog = (patient: Patient) => {
    setDiscountPatient(patient);
    setDiscountType(patient.discountType || 'fixed');
    setDiscountValueState(patient.discountValue ? patient.discountValue.toString() : '');
    setIsDiscountDialogOpen(true);
  };

  const handleApplyDiscount = async () => {
    if (!user || !clinicId || !discountPatient) {
      toast({ title: "Error", description: "You must be logged in.", variant: "destructive" });
      return;
    }

    const value = parseFloat(discountValueState) || 0;
    const success = await updatePatient(clinicId, discountPatient.id, {
      discountType: discountType,
      discountValue: value
    });

    if (success) {
      toast({ title: "Discount Applied", description: `Discount applied to ${discountPatient.firstName}.` });
      setIsDiscountDialogOpen(false);
    } else {
      toast({ title: "Error", description: "Could not apply discount to patient.", variant: "destructive" });
    }
  };


  useEffect(() => {
    if (!user || !db || !clinicId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const proceduresColRef = collection(db, "clinics", clinicId, "procedures");
    const unsubscribeProcedures = onSnapshot(proceduresColRef, (snapshot) => {
      const fetchedProcedures: Procedure[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      } as Procedure));
      setProcedures(fetchedProcedures.sort((a, b) => a.name.localeCompare(b.name)));
    }, (err) => {
      console.warn("Could not fetch procedures for linking:", err);
    });

    const patientsColRef = collection(db, "clinics", clinicId, "patients");
    const unsubscribePatients = onSnapshot(
      patientsColRef,
      (snapshot) => {
        const fetched: Patient[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (isPatient(data)) {
            fetched.push({
              id: d.id,
              ...data,
              createdAt: (data as any).createdAt?.toDate?.() || data.createdAt,
              updatedAt: (data as any).updatedAt?.toDate?.() || data.updatedAt,
            } as Patient);
          }
        });
        setPatients(fetched.sort((a, b) => getPatientTime(b) - getPatientTime(a)));
        setIsLoading(false);
        setError(null);
      },
      (err) => {
        const permissionError = new FirestorePermissionError({
          path: patientsColRef.path,
          operation: 'list',
        });
        errorEmitter.emit('permission-error', permissionError);
        console.error("Firestore Error on patients snapshot:", err);
        setError("Failed to fetch patients. Check permissions.");
        setIsLoading(false);
      }
    );

    const transactionsColRef = collection(db, "clinics", clinicId, "transactions");
    const unsubTransactions = onSnapshot(transactionsColRef, (snapshot) => {
        setTransactions(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Transaction)));
    }, (err) => console.warn("Could not fetch transactions:", err));
    
    const prescriptionsColRef = collection(db, "clinics", clinicId, "prescriptions");
    const unsubPrescriptions = onSnapshot(prescriptionsColRef, (snapshot) => {
        setPrescriptions(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Prescription)));
    }, (err) => console.warn("Could not fetch prescriptions:", err));


    return () => {
      unsubscribePatients();
      unsubscribeProcedures();
      unsubTransactions();
      unsubPrescriptions();
    };
  }, [user, db, clinicId]);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };
  
  const handleDateChange = (date: Date | undefined) => {
    if (date) {
      setFormData(prev => ({...prev, dateOfBirth: format(date, "yyyy-MM-dd")}))
    }
  }

  const handleSelectChange = (value: "Male" | "Female" | "Other") => {
    setFormData((prev) => ({ ...prev, gender: value }));
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, files } = e.target;
    if (files) setFormData((prev) => ({ ...prev, [name]: Array.from(files) }));
  };

  const handleTeethChange = async (patientId: string, teeth: MarkedTooth[]) => {
    if (!clinicId) return;
    const success = await updatePatient(clinicId, patientId, { markedTeeth: teeth });
    // Toast notifications are handled inside the dental chart for better user experience
  };
  
  const handleObservationsChange = async (patientId: string, observations: string[]) => {
    if (!clinicId) return;
    const success = await updatePatient(clinicId, patientId, { stagedObservations: observations });
    if (success) {
      toast({
        title: "Observations Updated",
        description: "The patient's staged observations have been saved.",
      });
    } else {
      toast({
        title: "Update Failed",
        description: "Could not save the observations.",
        variant: "destructive",
      });
    }
  };

  const openAddForm = () => {
    setEditingPatientId(null);
    setFormData(initialPatientData);
    setAge('');
    setPendingFiles({ photos: [], xrays: [], scans: [] });
    setPendingUrls({ photos: [], xrays: [], scans: [] });
    setIsFormOpen(true);
  };

  const isPatientFormDirty = useCallback(() => {
    if (!isFormOpen) return false;
    if (editingPatientId) {
      const orig = patients.find(p => p.id === editingPatientId);
      if (!orig) return false;
      return (
        formData.firstName !== (orig.firstName || '') ||
        formData.lastName !== (orig.lastName || '') ||
        formData.contactNumber !== (orig.contactNumber || '') ||
        formData.dateOfBirth !== (orig.dateOfBirth || '') ||
        formData.gender !== (orig.gender || 'Other') ||
        (formData.email || '') !== (orig.email || '') ||
        (formData.whatsappId || '') !== (orig.whatsappId || '') ||
        (formData.address || '') !== (orig.address || '') ||
        (formData.occupation || '') !== (orig.occupation || '') ||
        (formData.bloodGroup || '') !== (orig.bloodGroup || '') ||
        (formData.medicalHistory || '') !== (orig.medicalHistory || '') ||
        (formData.dentalHistory || '') !== (orig.dentalHistory || '') ||
        (formData.diagnosis || '') !== (orig.diagnosis || '') ||
        (formData.treatmentPlan || '') !== (orig.treatmentPlan || '') ||
        pendingFiles.photos.length > 0 ||
        pendingFiles.xrays.length > 0 ||
        pendingFiles.scans.length > 0
      );
    }
    return (
      formData.firstName.trim() !== '' ||
      formData.lastName.trim() !== '' ||
      formData.contactNumber.trim() !== '' ||
      formData.dateOfBirth.trim() !== '' ||
      formData.gender !== 'Other' ||
      (formData.email || '').trim() !== '' ||
      (formData.whatsappId || '').trim() !== '' ||
      (formData.address || '').trim() !== '' ||
      (formData.occupation || '').trim() !== '' ||
      (formData.bloodGroup || '').trim() !== '' ||
      (formData.medicalHistory || '').trim() !== '' ||
      (formData.dentalHistory || '').trim() !== '' ||
      (formData.diagnosis || '').trim() !== '' ||
      (formData.treatmentPlan || '').trim() !== '' ||
      formData.isConsult ||
      (formData.consultLocation || '').trim() !== '' ||
      pendingFiles.photos.length > 0 ||
      pendingFiles.xrays.length > 0 ||
      pendingFiles.scans.length > 0
    );
  }, [isFormOpen, editingPatientId, formData, pendingFiles, patients]);

  const { requestClose: requestClosePatientForm } = useFormDiscardGuard({
    enabled: isFormOpen,
    isDirty: isPatientFormDirty,
    onDiscard: () => {
      setIsFormOpen(false);
      setEditingPatientId(null);
      setFormData(initialPatientData);
      setAge('');
      setPendingFiles({ photos: [], xrays: [], scans: [] });
      setPendingUrls({ photos: [], xrays: [], scans: [] });
    },
  });

  const openEditForm = (patient: Patient) => {
    setEditingPatientId(patient.id);
    setFormData({
      ...initialPatientData,
      ...patient,
      markedTeeth: patient.markedTeeth || [],
      stagedObservations: patient.stagedObservations || [],
      photos: [],
      videos: [],
    });
    setAge(''); // Reset age field on edit
    setPendingFiles({ photos: [], xrays: [], scans: [] });
    setPendingUrls({ photos: [], xrays: [], scans: [] });
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || !db || !clinicId) {
      toast({ title: "Error", description: "You must be logged in to a clinic.", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    let success = false;
    let finalPatientId = editingPatientId;
    try {
      if (editingPatientId) {
        success = await updatePatient(clinicId, editingPatientId, formData);
        if (success) {
          toast({
            title: "Patient Updated",
            description: `${formData.firstName} ${formData.lastName} updated successfully.`,
          });
        }
      } else {
        const newId = await addPatient(clinicId, formData);
        if (newId) {
          success = true;
          finalPatientId = newId;
          toast({
            title: "Patient Added",
            description: `${formData.firstName} ${formData.lastName} added successfully.`,
          });
        }
      }

      // Handle pending files
      if (success && finalPatientId) {
        setIsUploadingPhotos(true);
        try {
          const types: ('photos' | 'xrays' | 'scans')[] = ['photos', 'xrays', 'scans'];
          for (const type of types) {
            if (pendingFiles[type].length > 0) {
              const newUrls: string[] = [];
              for (const file of pendingFiles[type]) {
                const url = await uploadPatientFile(clinicId, finalPatientId, file, user.uid, type);
                if (url) newUrls.push(url);
              }
              if (newUrls.length > 0) {
                const existingFiles = ((formData[type] as unknown as string[]) || []);
                await updatePatient(clinicId, finalPatientId, { [type]: [...existingFiles, ...newUrls] });
              }
            }
          }
        } catch (uploadErr: any) {
          console.error("File upload error:", uploadErr);
          toast({ title: "File Upload Failed", description: "Patient saved, but some files failed to upload.", variant: "destructive" });
        } finally {
          setIsUploadingPhotos(false);
        }
      }

      if (success) {
        setFormData(initialPatientData);
        setAge('');
        setIsFormOpen(false);
        setEditingPatientId(null);
        setPendingFiles({ photos: [], xrays: [], scans: [] });
        setPendingUrls({ photos: [], xrays: [], scans: [] });
      } else {
        toast({
          title: `Error ${editingPatientId ? 'Updating' : 'Adding'} Patient`,
          description: "An unexpected error occurred. The operation may have been blocked by security rules.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      console.error("Error saving patient:", err);
      toast({
        title: `Error ${editingPatientId ? 'Updating' : 'Adding'} Patient`,
        description: err.message || "An unexpected error occurred. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePatient = async () => {
    if (!user || !db || !patientToDelete?.id || !clinicId) return;

    const success = await deletePatient(clinicId, patientToDelete.id);

    if (success) {
      toast({
        title: "Patient Deleted",
        description: `${patientToDelete.firstName} ${patientToDelete.lastName} deleted.`,
      });
    } else {
      toast({
        title: "Error",
        description: "Could not delete patient. Check security rules.",
        variant: "destructive",
      });
    }
    setPatientToDelete(null);
  };

  const handleLinkProcedure = async () => {
    if (!patientToLink || proceduresToLink.length === 0 || !user || !clinicId) {
      toast({ title: "Error", description: "Please select at least one procedure.", variant: "destructive" });
      return;
    }

    const selectedProcedures = procedures.filter(p => proceduresToLink.includes(p.id));
    if (selectedProcedures.length === 0) {
      toast({ title: "Error", description: "Selected procedures not found.", variant: "destructive" });
      return;
    }

    const newLinkedProcedures: LinkedProcedure[] = selectedProcedures.map(procedure => ({
      procedureId: procedure.id,
      procedureName: procedure.name,
      cost: procedure.cost,
      quantity: quantityToLink,
      date: new Date().toISOString(),
      subProcedures: getPresetSubProcedures(procedure.name).map(name => ({ name, completed: false })),
      ...(toothNumberToLink.trim() && { toothNumber: toothNumberToLink.trim() }),
    }));

    const updatedLinkedProcedures = [...(patientToLink.linkedProcedures || []), ...newLinkedProcedures];

    const success = await updatePatient(clinicId, patientToLink.id, { linkedProcedures: updatedLinkedProcedures });

    if (success) {
      toast({ title: "Procedures Linked", description: `${selectedProcedures.length} procedure(s) linked to ${patientToLink.firstName}. This will update their billable amount.` });
      setProceduresToLink([]);
      setToothNumberToLink('');
      setQuantityToLink(1);
      setIsLinkDialogOpen(false);
      setPatientToLink(null);
    } else {
      toast({ title: "Linking Failed", description: "Could not link procedures. Check security rules.", variant: "destructive" });
    }
  };

  const handleUnlinkProcedure = async (patient: Patient, procedureIndex: number) => {
    if (!user || !clinicId) return;

    const procedureToUnlink = patient.linkedProcedures?.[procedureIndex];
    if (!procedureToUnlink) return;

    const updatedProcedures = patient.linkedProcedures?.filter((_, index) => index !== procedureIndex);

    const success = await updatePatient(clinicId, patient.id, { linkedProcedures: updatedProcedures });

    if (success) {
      toast({ title: "Procedure Unlinked", description: `"${procedureToUnlink.procedureName}" has been removed from the patient's record.` });
    } else {
      toast({ title: "Unlinking Failed", description: "Could not unlink procedure.", variant: "destructive" });
    }
  };
  
  const handleOpenLinkDialog = (patient: Patient) => {
    setPatientToLink(patient);
    setIsLinkDialogOpen(true);
  };

  const handleSaveProcedureCost = async (patientId: string, procedureIndex: number, newCost: number) => {
    if (!user || !clinicId) {
      toast({ title: "Error", description: "You must be logged in.", variant: "destructive" });
      return;
    }
    const patient = patients.find(p => p.id === patientId);
    if (!patient || !patient.linkedProcedures) return;

    const updatedProcedures = patient.linkedProcedures.map((proc, index) => {
      if (index === procedureIndex) {
        return { ...proc, cost: newCost };
      }
      return proc;
    });

    const success = await updatePatient(clinicId, patientId, { linkedProcedures: updatedProcedures });
    if (success) {
        toast({ title: "Procedure Cost Updated" });
    } else {
        toast({ title: "Update Failed", description: "Could not save the procedure cost.", variant: "destructive" });
    }
  };
  
  const handleSaveProcedureQuantity = async (patientId: string, procedureIndex: number, newQuantity: number) => {
    if (!user || !clinicId) return;
    const patient = patients.find(p => p.id === patientId);
    if (!patient || !patient.linkedProcedures) return;

    if (newQuantity < 1) {
        toast({ title: "Invalid Quantity", description: "Quantity cannot be less than 1.", variant: "destructive" });
        newQuantity = 1;
    }

    const updatedProcedures = patient.linkedProcedures.map((proc, index) => {
        if (index === procedureIndex) {
            return { ...proc, quantity: newQuantity };
        }
        return proc;
    });

    const success = await updatePatient(clinicId, patientId, { linkedProcedures: updatedProcedures });
    if (success) {
        toast({ title: "Procedure Quantity Updated" });
    } else {
         toast({ title: "Update Failed", variant: "destructive" });
    }
  };
  
  const handleSaveProcedureNotes = async (patientId: string, procedureIndex: number, newNotes: string) => {
    if (!user || !clinicId) return;
    const patient = patients.find(p => p.id === patientId);
    if (!patient || !patient.linkedProcedures) return;

    const updatedProcedures = patient.linkedProcedures.map((proc, index) => {
        if (index === procedureIndex) {
            return { ...proc, toothNumber: newNotes };
        }
        return proc;
    });

    const success = await updatePatient(clinicId, patientId, { linkedProcedures: updatedProcedures });
    if (success) {
        toast({ title: "Procedure Notes Updated" });
    } else {
        toast({ title: "Update Failed", variant: "destructive" });
    }
  };

  const handleAgeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const newAge = e.target.value;
    setAge(newAge);
  };

  const handleAgeBlur = () => {
      const ageNum = parseInt(age as string, 10);
      if (!isNaN(ageNum) && ageNum > 0) {
        const birthDate = subYears(new Date(), ageNum);
        const formattedDate = format(new Date(birthDate.getFullYear(), 0, 1), 'yyyy-MM-dd');
        setFormData(prev => ({ ...prev, dateOfBirth: formattedDate }));
        toast({
            title: "Date of Birth Calculated",
            description: `Set to ${formattedDate} based on age.`,
        });
      }
  };

  // Payment Transaction Handlers
  const handleOpenEditTransaction = (trans: Transaction) => {
    setTransactionToEdit(trans);
    setEditAmount(String(trans.amount || ''));
    setEditPaymentDate(trans.paymentDate || trans.date || new Date().toISOString().split('T')[0]);
    setEditPaymentMethod(trans.paymentMethod || 'Cash');
    setEditCategory(trans.category || 'Procedure Payment');
    setEditDescription(trans.description || '');
    setIsEditTransactionOpen(true);
  };

  const handleSaveEditTransaction = async () => {
    if (!user || !clinicId || !transactionToEdit) return;
    const numAmount = parseFloat(editAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      toast({ title: "Invalid Amount", description: "Please enter a valid payment amount.", variant: "destructive" });
      return;
    }
    if (!editPaymentDate) {
      toast({ title: "Date Required", description: "Please select a payment date.", variant: "destructive" });
      return;
    }

    setIsSubmittingTransaction(true);
    const success = await updateTransaction(clinicId, transactionToEdit.id, {
      amount: numAmount,
      paymentDate: editPaymentDate,
      date: editPaymentDate,
      paymentMethod: editPaymentMethod,
      category: editCategory,
      description: editDescription.trim(),
    });
    setIsSubmittingTransaction(false);

    if (success) {
      toast({ title: "Payment Updated", description: `Updated payment of ₹${numAmount.toLocaleString()}.` });
      setIsEditTransactionOpen(false);
      setTransactionToEdit(null);
    } else {
      toast({ title: "Update Failed", description: "Could not update the payment transaction.", variant: "destructive" });
    }
  };

  const handleConfirmDeleteTransaction = async () => {
    if (!user || !clinicId || !transactionToDelete) return;
    setIsSubmittingTransaction(true);
    const success = await deleteTransaction(clinicId, transactionToDelete.id);
    setIsSubmittingTransaction(false);

    if (success) {
      toast({ title: "Payment Deleted", description: `Payment of ₹${transactionToDelete.amount.toLocaleString()} was deleted.` });
      setTransactionToDelete(null);
    } else {
      toast({ title: "Delete Failed", description: "Could not delete the payment transaction.", variant: "destructive" });
    }
  };

  const handleOpenRecordPayment = (patient: Patient, defaultAmount?: number) => {
    setRecordPaymentPatient(patient);
    setRecordAmount(defaultAmount && defaultAmount > 0 ? String(defaultAmount) : '');
    setRecordPaymentDate(new Date().toISOString().split('T')[0]);
    setRecordPaymentMethod('Cash');
    setRecordCategory('Procedure Payment');
    setRecordDescription('');
    setIsRecordPaymentOpen(true);
  };

  const handleSaveRecordPayment = async () => {
    if (!user || !clinicId || !recordPaymentPatient) return;
    const numAmount = parseFloat(recordAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      toast({ title: "Invalid Amount", description: "Please enter a valid payment amount.", variant: "destructive" });
      return;
    }
    if (!recordPaymentDate) {
      toast({ title: "Date Required", description: "Please select a payment date.", variant: "destructive" });
      return;
    }

    setIsSubmittingTransaction(true);
    const id = await addTransaction(clinicId, {
      type: 'Earning',
      amount: numAmount,
      paymentDate: recordPaymentDate,
      date: recordPaymentDate,
      paymentMethod: recordPaymentMethod,
      category: recordCategory,
      description: recordDescription.trim() || `Payment from ${recordPaymentPatient.firstName} ${recordPaymentPatient.lastName}`,
      patientId: recordPaymentPatient.id,
      patientName: `${recordPaymentPatient.firstName} ${recordPaymentPatient.lastName}`.trim(),
      isConsult: recordPaymentPatient.isConsult || false,
      consultLocation: recordPaymentPatient.consultLocation || '',
    } as any);
    setIsSubmittingTransaction(false);

    if (id) {
      toast({ title: "Payment Recorded", description: `Recorded payment of ₹${numAmount.toLocaleString()}.` });
      setIsRecordPaymentOpen(false);
      setRecordPaymentPatient(null);
    } else {
      toast({ title: "Error", description: "Could not record payment.", variant: "destructive" });
    }
  };

  const filteredPatients = useMemo(() => {
    const isConsultList = activeTab === 'consults';
    const list = patients
      .filter(p => (p.isConsult || false) === isConsultList)
      .filter(p => {
        if (!searchQuery) return true;
        const query = searchQuery.toLowerCase();
        const fullName = `${p.firstName.toLowerCase()} ${p.lastName.toLowerCase()}`;
        return fullName.includes(query) || (p.contactNumber && p.contactNumber.toLowerCase().includes(query));
      });

    return list.slice().sort((a, b) => {
      if (sortBy === 'date-desc') {
        return getPatientTime(b) - getPatientTime(a);
      }
      if (sortBy === 'date-asc') {
        return getPatientTime(a) - getPatientTime(b);
      }
      if (sortBy === 'name-asc') {
        const nameA = `${a.firstName || ''} ${a.lastName || ''}`.trim().toLowerCase();
        const nameB = `${b.firstName || ''} ${b.lastName || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      }
      if (sortBy === 'name-desc') {
        const nameA = `${a.firstName || ''} ${a.lastName || ''}`.trim().toLowerCase();
        const nameB = `${b.firstName || ''} ${b.lastName || ''}`.trim().toLowerCase();
        return nameB.localeCompare(nameA);
      }
      return 0;
    });
  }, [patients, searchQuery, activeTab, sortBy]);

  const renderPatientDetailView = (patient: Patient) => {
    const showAllDetails = !!expandedDetails[patient.id];
    const setShowAllDetails = (val: boolean) => setExpandedDetails(prev => ({ ...prev, [patient.id]: val }));
    const patientTransactions = transactions
      .filter(t => t.patientId === patient.id && t.type === 'Earning')
      .sort((a, b) => {
        const dateA = new Date(a.paymentDate || a.date || 0).getTime();
        const dateB = new Date(b.paymentDate || b.date || 0).getTime();
        return dateB - dateA;
      });
    const patientPrescriptions = prescriptions.filter(p => p.patientId === patient.id);

    const baseBillable = patient.linkedProcedures?.reduce((acc, proc) => acc + (proc.cost * (proc.quantity || 1)), 0) || 0;
    let discount = 0;
    if (patient.discountType === 'percentage' && patient.discountValue) {
      discount = (baseBillable * patient.discountValue) / 100;
    } else if (patient.discountType === 'fixed' && patient.discountValue) {
      discount = patient.discountValue;
    }
    const totalBillable = Math.max(0, baseBillable - discount);
    const totalPaid = patientTransactions.reduce((acc, t) => acc + t.amount, 0);
    const balanceDue = totalBillable - totalPaid;
    const financials = { baseBillable, discountAmount: discount, totalBillable, totalPaid, balanceDue };
    
    const handlePrint = () => {
        window.print();
    }

    return (
        <div className="space-y-4">
            {/* Patient Details Container (Level 2 Nested Hierarchy) */}
            <div className="rounded-xl bg-card border border-border/80 p-3.5 sm:p-5 shadow-xs no-print">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="flex items-start gap-3 sm:gap-4">
                        <Avatar className="h-12 w-12 sm:h-16 sm:w-16 shrink-0 ring-2 ring-primary/20">
                            <AvatarImage src={undefined} />
                            <AvatarFallback className="text-base sm:text-lg font-bold bg-primary/10 text-primary">
                                {patient.firstName?.[0]}{patient.lastName?.[0]}
                            </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base sm:text-xl font-bold text-foreground truncate">
                                    {patient.firstName} {patient.lastName}
                                </h3>
                                {patient.isConsult ? (
                                    <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10 text-xs">
                                        Consult @ {patient.consultLocation || 'N/A'}
                                    </Badge>
                                ) : (
                                    <Badge variant="secondary" className="text-xs">Primary Patient</Badge>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                Patient File &bull; Record ID: <span className="font-mono">{patient.id.slice(0, 8)}</span>
                            </p>
                        </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                        <Button variant="outline" size="sm" className="h-8 text-xs font-medium" onClick={(e) => { e.stopPropagation(); openEditForm(patient); }}>
                            <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit Record
                        </Button>
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="destructive" size="sm" className="h-8 px-2.5" onClick={(e) => {e.stopPropagation(); setPatientToDelete(patient);}}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                                    <AlertDialogDescription>This will permanently delete {patientToDelete?.firstName} {patientToDelete?.lastName}'s record.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel onClick={(e) => { e.stopPropagation(); setPatientToDelete(null); }}>Cancel</AlertDialogCancel>
                                    <AlertDialogAction onClick={(e) => { e.stopPropagation(); handleDeletePatient(); }}>Delete</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>
                </div>

                {/* Key-Value Details Grid - Collapsible */}
                {showAllDetails ? (
                    <div className="mt-3.5 pt-3 border-t border-border/60 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs sm:text-sm">
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="font-medium text-foreground">DOB:</span>
                                <span className="truncate">{patient.dateOfBirth ? `${format(new Date(patient.dateOfBirth), 'dd/MM/yyyy')} (${differenceInYears(new Date(), new Date(patient.dateOfBirth))} yrs)` : 'N/A'}</span>
                            </div>
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                <Phone className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="font-medium text-foreground">Phone:</span>
                                <span className="truncate">{patient.contactNumber || 'N/A'}</span>
                            </div>
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                <MessageSquare className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                <span className="font-medium text-foreground">WhatsApp:</span>
                                <span className="truncate">{patient.whatsappId || 'N/A'}</span>
                            </div>
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                <Mail className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="font-medium text-foreground">Email:</span>
                                <span className="truncate">{patient.email || 'N/A'}</span>
                            </div>
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                <User className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="font-medium text-foreground">Gender:</span>
                                <span className="truncate">{patient.gender || 'N/A'}</span>
                            </div>
                            {patient.bloodGroup && (
                                <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                    <span className="font-medium text-foreground">Blood:</span>
                                    <span className="truncate">{patient.bloodGroup}</span>
                                </div>
                            )}
                            {patient.occupation && (
                                <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md">
                                    <span className="font-medium text-foreground">Occupation:</span>
                                    <span className="truncate">{patient.occupation}</span>
                                </div>
                            )}
                            <div className="flex items-center gap-2 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-2.5 py-1.5 rounded-md sm:col-span-2 lg:col-span-3">
                                <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="font-medium text-foreground">Address:</span>
                                <span className="truncate">{patient.address || 'N/A'}</span>
                            </div>
                        </div>
                        <div className="flex justify-end pt-0.5">
                            <Button 
                                variant="ghost" 
                                size="sm" 
                                className="h-6 text-xs text-muted-foreground hover:text-foreground gap-1 px-2"
                                onClick={() => setShowAllDetails(false)}
                            >
                                <span>Collapse</span>
                                <ChevronUp className="h-3 w-3" />
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <div className="flex items-center gap-3 sm:gap-4 flex-wrap overflow-hidden">
                            {patient.contactNumber && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Phone className="h-3 w-3 text-primary shrink-0" />
                                    <span className="truncate">{patient.contactNumber}</span>
                                </span>
                            )}
                            {patient.dateOfBirth && (
                                <span className="inline-flex items-center gap-1.5">
                                    <CalendarIcon className="h-3 w-3 text-primary shrink-0" />
                                    <span>{differenceInYears(new Date(), new Date(patient.dateOfBirth))} yrs</span>
                                </span>
                            )}
                            {patient.gender && patient.gender !== 'Other' && (
                                <span className="inline-flex items-center gap-1.5">
                                    <User className="h-3 w-3 text-primary shrink-0" />
                                    <span>{patient.gender}</span>
                                </span>
                            )}
                        </div>
                        <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-6 text-xs text-primary hover:text-primary/80 gap-1 px-2 font-medium shrink-0 ml-auto"
                            onClick={() => setShowAllDetails(true)}
                        >
                            <span>See all</span>
                            <ChevronDown className="h-3 w-3" />
                        </Button>
                    </div>
                )}
            </div>

            <Tabs value={patientDetailTabs[patient.id] || "procedures"} onValueChange={(val) => setPatientDetailTabs(prev => ({ ...prev, [patient.id]: val }))}>
                {/* Tabs on full width on mobile with Print below. Side-by-side on laptop */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 no-print mb-4">
                    <div className="w-full sm:w-auto overflow-x-auto whitespace-nowrap pb-1 sm:pb-0">
                        <TabsList className="inline-flex w-max sm:w-auto">
                            <TabsTrigger value="procedures">
                                <ClipboardList className="mr-1.5 h-4 w-4" />Procedures
                            </TabsTrigger>
                            <TabsTrigger value="dental-chart">Dental Chart</TabsTrigger>
                            <TabsTrigger value="history">
                                <BriefcaseMedical className="mr-1 h-4 w-4" />History
                            </TabsTrigger>
                            <TabsTrigger value="attachments">
                                <Upload className="mr-1 h-4 w-4" />Attachments
                            </TabsTrigger>
                            <TabsTrigger value="billing">
                                <Wallet className="mr-1 h-4 w-4" />Billing
                            </TabsTrigger>
                            <TabsTrigger value="prescriptions">
                                <FileText className="mr-1 h-4 w-4" />Prescriptions
                            </TabsTrigger>
                        </TabsList>
                    </div>
                    <div className="flex justify-end sm:block">
                        <Button variant="outline" onClick={handlePrint} className="no-print">
                            <Printer className="mr-2 h-4 w-4" />Print
                        </Button>
                    </div>
                </div>

                {/* Dedicated Procedures & Sub-procedures Tab */}
                <TabsContent value="procedures" className="mt-4">
                    <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
                        <CardContent className="p-0 sm:p-6 space-y-5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b">
                                <div>
                                    <h4 className="font-semibold text-base sm:text-lg flex items-center gap-2 text-foreground">
                                        <ClipboardList className="h-5 w-5 text-primary" />
                                        Procedures & Sub-procedures
                                    </h4>
                                    <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                                        All procedures performed on {patient.firstName} {patient.lastName} along with completion dates and clinical notes.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    {patient.linkedProcedures && patient.linkedProcedures.length > 0 && (
                                        <Badge variant="outline" className="text-xs font-normal">
                                            {patient.linkedProcedures.length} procedure{patient.linkedProcedures.length === 1 ? '' : 's'}
                                        </Badge>
                                    )}
                                    <Button 
                                        size="sm" 
                                        className="gap-1.5 text-xs font-medium h-8"
                                        onClick={() => {
                                            setPatientToLink(patient);
                                            setProceduresToLink([]);
                                            setToothNumberToLink('');
                                            setQuantityToLink(1);
                                            setIsLinkDialogOpen(true);
                                        }}
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Link Procedure
                                    </Button>
                                </div>
                            </div>

                            {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) ? (
                                <div className="text-center py-12 border border-dashed rounded-xl bg-muted/20">
                                    <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
                                    <p className="text-sm font-semibold text-foreground">No procedures recorded for this patient yet</p>
                                    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                                        Add or link a procedure to start tracking individual sub-procedures, milestones, and notes.
                                    </p>
                                    <Button 
                                        size="sm" 
                                        variant="outline" 
                                        className="mt-4 gap-1.5 text-xs"
                                        onClick={() => {
                                            setPatientToLink(patient);
                                            setProceduresToLink([]);
                                            setToothNumberToLink('');
                                            setQuantityToLink(1);
                                            setIsLinkDialogOpen(true);
                                        }}
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Link First Procedure
                                    </Button>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {patient.linkedProcedures.map((proc, pIndex) => {
                                        const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                                        const stepsTotal = subSteps.length;
                                        const stepsCompleted = subSteps.filter(s => s.completed).length;
                                        const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                                        const procStartDate = proc.date ? formatSafeDate(proc.date) : '';

                                        return (
                                            <div key={pIndex} className="border rounded-xl bg-card/80 p-4 sm:p-5 shadow-sm space-y-3.5">
                                                {/* Procedure Card Header */}
                                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="font-semibold text-base text-foreground">
                                                                {proc.procedureName}
                                                            </span>
                                                            {proc.toothNumber && (
                                                                <Badge variant="outline" className="text-3xs px-1.5 py-0 h-4 border-primary/30 text-primary">
                                                                    Tooth #{proc.toothNumber}
                                                                </Badge>
                                                            )}
                                                            {procStartDate && (
                                                                <span className="text-xs font-medium text-muted-foreground">
                                                                    &bull; Date: {procStartDate}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            {stepsCompleted}/{stepsTotal} completed
                                                        </span>
                                                        <Badge 
                                                            variant="outline"
                                                            className={cn(
                                                                "text-xs font-semibold px-2 py-0.5",
                                                                stepsPct === 100 
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400" 
                                                                    : stepsPct >= 50 
                                                                    ? "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/40 dark:text-blue-400" 
                                                                    : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400"
                                                            )}
                                                        >
                                                            {stepsPct}%
                                                        </Badge>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                                            title={`Remove ${proc.procedureName} from patient record`}
                                                            onClick={() => handleUnlinkProcedure(patient, pIndex)}
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </div>

                                                {/* Progress Bar */}
                                                <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                                                    <div 
                                                        className={cn(
                                                            "h-full rounded-full transition-all duration-300", 
                                                            stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500"
                                                        )} 
                                                        style={{ width: `${stepsPct}%` }} 
                                                    />
                                                </div>

                                                {/* Sub-procedures Checklist with Recorded Dates */}
                                                <div className="space-y-1.5 pt-1">
                                                    <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                                                        <span>Sub-procedures & Milestones</span>
                                                        <span className="font-normal lowercase text-3xs text-muted-foreground/75">click checkbox to toggle status</span>
                                                    </p>
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                        {subSteps.map((step, sIndex) => {
                                                            const stepDate = step.completedAt || (step.completed ? proc.date : undefined);

                                                            return (
                                                                <div 
                                                                    key={sIndex}
                                                                    className={cn(
                                                                        "flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs transition-colors",
                                                                        step.completed 
                                                                            ? "bg-emerald-500/10 border-emerald-500/30 text-foreground" 
                                                                            : "bg-muted/20 border-border/50 text-muted-foreground hover:bg-muted/40"
                                                                    )}
                                                                >
                                                                    <div className="flex flex-col min-w-0 flex-1">
                                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                                            <Checkbox 
                                                                                checked={step.completed}
                                                                                onCheckedChange={() => handleTogglePatientSubProcedure(patient, pIndex, sIndex)}
                                                                                className="h-3.5 w-3.5 shrink-0"
                                                                            />
                                                                            <span className={cn(
                                                                                "truncate font-medium text-xs leading-tight",
                                                                                step.completed ? "text-foreground" : "text-muted-foreground"
                                                                            )}>
                                                                                {step.name}
                                                                            </span>
                                                                            {step.isCustom && (
                                                                                <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 bg-primary/10 text-primary border-primary/20 shrink-0">
                                                                                    Custom
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                        {step.notes && (
                                                                            <div className="ml-6 mt-1 flex items-start gap-1 text-2xs italic text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/20 px-2 py-0.5 rounded border border-amber-200/60 dark:border-amber-900/40">
                                                                                <span>📝</span>
                                                                                <span className="break-words font-normal">{step.notes}</span>
                                                                            </div>
                                                                        )}
                                                                    </div>

                                                                    {/* Recorded Date Display & Actions */}
                                                                    <div className="shrink-0 flex items-center gap-1.5 text-right">
                                                                        {step.completed ? (
                                                                            <span 
                                                                                title={formatSafeDateTime(stepDate)} 
                                                                                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 px-2 py-0.5 rounded-full"
                                                                            >
                                                                                <CalendarIcon className="h-3 w-3 shrink-0" />
                                                                                Recorded: {formatSafeDate(stepDate)}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-3xs text-muted-foreground/60 italic px-1">
                                                                                Pending
                                                                            </span>
                                                                        )}
                                                                        <DropdownMenu>
                                                                            <DropdownMenuTrigger asChild>
                                                                                <button
                                                                                    type="button"
                                                                                    className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
                                                                                    title="More options"
                                                                                >
                                                                                    <MoreVertical className="h-3.5 w-3.5" />
                                                                                </button>
                                                                            </DropdownMenuTrigger>
                                                                            <DropdownMenuContent align="end" className="text-xs">
                                                                                <DropdownMenuItem
                                                                                    className="text-destructive focus:text-destructive text-xs cursor-pointer gap-2"
                                                                                    onClick={() => setSubStepToDelete({
                                                                                        patient,
                                                                                        procedureIndex: pIndex,
                                                                                        stepIndex: sIndex,
                                                                                        stepName: step.name,
                                                                                        procedureName: proc.procedureName,
                                                                                    })}
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                    <span>Delete subprocedure for this patient</span>
                                                                                </DropdownMenuItem>
                                                                            </DropdownMenuContent>
                                                                        </DropdownMenu>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
                <TabsContent value="dental-chart" className="mt-4">
                    <DentalChart
                        markedTeeth={patient.markedTeeth || []}
                        onTeethChange={(teeth) => handleTeethChange(patient.id, teeth)}
                        stagedObservations={patient.stagedObservations || []}
                        onObservationsChange={(observations) => handleObservationsChange(patient.id, observations)}
                    />
                </TabsContent>
                <TabsContent value="history" className="mt-4">
                    <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
                        <CardContent className="p-0 sm:p-6 space-y-6">
                            <div className="space-y-4">
                                <div><h4 className="font-semibold">Medical History</h4><p className="text-muted-foreground">{patient.medicalHistory || 'No medical history recorded.'}</p></div>
                                <div><h4 className="font-semibold">Allergies</h4><p className="text-muted-foreground">{patient.allergies || 'No allergies recorded.'}</p></div>
                                <Separator/>
                                <div><h4 className="font-semibold">Dental History</h4><p className="text-muted-foreground">{patient.dentalHistory || 'No dental history recorded.'}</p></div>
                            </div>

                            <Separator/>

                            {/* Procedure & Sub-procedure History with Recorded Dates */}
                            <div className="space-y-4 pt-1">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                    <div>
                                        <h4 className="font-semibold text-base flex items-center gap-2 text-foreground">
                                            <Activity className="h-4 w-4 text-primary" />
                                            Procedure & Sub-procedure History
                                        </h4>
                                        <p className="text-xs text-muted-foreground">
                                            Clinical milestones and recorded completion dates for this patient.
                                        </p>
                                    </div>
                                    {patient.linkedProcedures && patient.linkedProcedures.length > 0 && (
                                        <Badge variant="outline" className="self-start sm:self-auto text-xs font-normal">
                                            {patient.linkedProcedures.length} procedure{patient.linkedProcedures.length === 1 ? '' : 's'} linked
                                        </Badge>
                                    )}
                                </div>

                                {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) ? (
                                    <div className="text-center py-8 border border-dashed rounded-lg bg-muted/20">
                                        <Activity className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                                        <p className="text-sm font-medium text-foreground">No procedures recorded yet</p>
                                        <p className="text-xs text-muted-foreground mt-0.5">Link a procedure in the Billing tab or schedule an appointment to track sub-procedures.</p>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        {patient.linkedProcedures.map((proc, pIndex) => {
                                            const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                                            const stepsTotal = subSteps.length;
                                            const stepsCompleted = subSteps.filter(s => s.completed).length;
                                            const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                                            const procStartDate = proc.date ? formatSafeDate(proc.date) : '';

                                            return (
                                                <div key={pIndex} className="border rounded-lg bg-card/70 p-4 shadow-sm space-y-3">
                                                    {/* Procedure Card Header */}
                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="font-semibold text-sm sm:text-base text-foreground">
                                                                    {proc.procedureName}
                                                                </span>
                                                                {proc.toothNumber && (
                                                                    <Badge variant="outline" className="text-3xs px-1.5 py-0 h-4 border-primary/30 text-primary">
                                                                        Tooth #{proc.toothNumber}
                                                                    </Badge>
                                                                )}
                                                                {procStartDate && (
                                                                    <span className="text-xs text-muted-foreground">
                                                                        &bull; Initiated {procStartDate}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div className="flex items-center gap-2 shrink-0">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                {stepsCompleted}/{stepsTotal} completed
                                                            </span>
                                                            <Badge 
                                                                variant="outline"
                                                                className={cn(
                                                                    "text-xs font-semibold px-2 py-0.5",
                                                                    stepsPct === 100 
                                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400" 
                                                                        : stepsPct >= 50 
                                                                        ? "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/40 dark:text-blue-400" 
                                                                        : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400"
                                                                )}
                                                            >
                                                                {stepsPct}%
                                                            </Badge>
                                                        </div>
                                                    </div>

                                                    {/* Progress Bar */}
                                                    <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                                                        <div 
                                                            className={cn(
                                                                "h-full rounded-full transition-all duration-300", 
                                                                stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500"
                                                            )} 
                                                            style={{ width: `${stepsPct}%` }} 
                                                        />
                                                    </div>

                                                    {/* Sub-procedures Checklist with Recorded Dates */}
                                                    <div className="space-y-1.5 pt-1">
                                                        <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                                                            <span>Sub-procedures & Milestones</span>
                                                            <span className="font-normal lowercase text-3xs text-muted-foreground/75">click checkbox to toggle status</span>
                                                        </p>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                            {subSteps.map((step, sIndex) => {
                                                                const stepDate = step.completedAt || (step.completed ? proc.date : undefined);

                                                                return (
                                                                    <div 
                                                                        key={sIndex}
                                                                        className={cn(
                                                                            "flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs transition-colors",
                                                                            step.completed 
                                                                                ? "bg-emerald-500/10 border-emerald-500/30 text-foreground" 
                                                                                : "bg-muted/20 border-border/50 text-muted-foreground hover:bg-muted/40"
                                                                        )}
                                                                    >
                                                                        <div className="flex flex-col min-w-0 flex-1">
                                                                            <div className="flex items-center gap-2.5 min-w-0">
                                                                                <Checkbox 
                                                                                    checked={step.completed}
                                                                                    onCheckedChange={() => handleTogglePatientSubProcedure(patient, pIndex, sIndex)}
                                                                                    className="h-3.5 w-3.5 shrink-0"
                                                                                />
                                                                                <span className={cn(
                                                                                    "truncate font-medium text-xs leading-tight",
                                                                                    step.completed ? "text-foreground" : "text-muted-foreground"
                                                                                )}>
                                                                                    {step.name}
                                                                                </span>
                                                                                {step.isCustom && (
                                                                                    <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 bg-primary/10 text-primary border-primary/20 shrink-0">
                                                                                        Custom
                                                                                    </Badge>
                                                                                )}
                                                                            </div>
                                                                            {step.notes && (
                                                                                <div className="ml-6 mt-1 flex items-start gap-1 text-2xs italic text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/20 px-2 py-0.5 rounded border border-amber-200/60 dark:border-amber-900/40">
                                                                                    <span>📝</span>
                                                                                    <span className="break-words font-normal">{step.notes}</span>
                                                                                </div>
                                                                            )}
                                                                        </div>

                                                                        {/* Recorded Date Display & Actions */}
                                                                        <div className="shrink-0 flex items-center gap-1.5 text-right">
                                                                            {step.completed ? (
                                                                                <span 
                                                                                    title={formatSafeDateTime(stepDate)} 
                                                                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 px-2 py-0.5 rounded-full"
                                                                                >
                                                                                    <CalendarIcon className="h-3 w-3 shrink-0" />
                                                                                    Recorded: {formatSafeDate(stepDate)}
                                                                                </span>
                                                                            ) : (
                                                                                <span className="text-3xs text-muted-foreground/60 italic px-1">
                                                                                    Pending
                                                                                </span>
                                                                            )}
                                                                            <DropdownMenu>
                                                                                <DropdownMenuTrigger asChild>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
                                                                                        title="More options"
                                                                                    >
                                                                                        <MoreVertical className="h-3.5 w-3.5" />
                                                                                    </button>
                                                                                </DropdownMenuTrigger>
                                                                                <DropdownMenuContent align="end" className="text-xs">
                                                                                    <DropdownMenuItem
                                                                                        className="text-destructive focus:text-destructive text-xs cursor-pointer gap-2"
                                                                                        onClick={() => setSubStepToDelete({
                                                                                            patient,
                                                                                            procedureIndex: pIndex,
                                                                                            stepIndex: sIndex,
                                                                                            stepName: step.name,
                                                                                            procedureName: proc.procedureName,
                                                                                        })}
                                                                                    >
                                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                                        <span>Delete subprocedure for this patient</span>
                                                                                    </DropdownMenuItem>
                                                                                </DropdownMenuContent>
                                                                            </DropdownMenu>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>
                <TabsContent value="attachments" className="mt-4">
                  <Card className="border-none shadow-none bg-transparent">
                    <CardContent className="p-0 space-y-6">
                      {[
                        { type: 'photos', label: 'Patient Photos' },
                        { type: 'xrays', label: 'X-Rays / Radiographs' },
                        { type: 'scans', label: 'Intraoral Scans' }
                      ].map(({ type, label }) => {
                        const fileType = type as 'photos' | 'xrays' | 'scans';
                        const existingFiles = (patient[fileType] as string[] || []);
                        const isUploadingThis = uploadingForPatientId === patient.id && uploadingFileType === fileType;

                        return (
                          <div key={fileType}>
                            <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">{label}</p>
                            <div className="flex flex-wrap items-center gap-2">
                                {existingFiles.map((url, i) => (
                                    <div key={i} className="relative w-14 h-14 rounded-lg overflow-hidden border-2 border-border hover:border-primary transition-colors bg-muted">
                                        <button type="button" onClick={() => setPreviewFile({ url, type: fileType, index: i, patientId: patient.id })} className="block w-full h-full focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer">
                                            <img src={url} alt={`${label} ${i + 1}`} className="w-full h-full object-cover" />
                                        </button>
                                    </div>
                                ))}
                                {/* Add file button */}
                                <div className="relative">
                                    <input
                                        id={`card-upload-${fileType}-${patient.id}`}
                                        type="file"
                                        accept={fileType === 'scans' ? '.ply,.obj,.stl' : 'image/*,.dicom'}
                                        multiple
                                        className="hidden"
                                        onChange={(e) => handleCardFileSelect(e, fileType, patient.id)}
                                    />
                                    <label
                                        htmlFor={`card-upload-${fileType}-${patient.id}`}
                                        onClick={(e) => {
                                             if (Capacitor.isNativePlatform() && fileType !== 'scans') {
                                                e.preventDefault();
                                                handleNativeFilePicker('card', fileType, patient.id);
                                            }
                                        }}
                                        className="w-14 h-14 rounded-lg border-2 border-dashed border-muted-foreground/30 bg-muted/30 flex flex-col items-center justify-center cursor-pointer hover:border-primary hover:bg-primary/5 transition-colors"
                                    >
                                        {isUploadingThis ? (
                                            <span className="text-xs text-muted-foreground animate-pulse">...</span>
                                        ) : (
                                            <>
                                                <Camera className="h-4 w-4 text-muted-foreground" />
                                                <span className="text-[10px] text-muted-foreground mt-0.5">Add</span>
                                            </>
                                        )}
                                    </label>
                                </div>
                                {existingFiles.length === 0 && !isUploadingThis && (
                                    <span className="text-xs text-muted-foreground">No {label.toLowerCase()} yet</span>
                                )}
                            </div>
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                </TabsContent>
                <TabsContent value="billing" className="mt-4">
                     <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
                        <CardHeader className="px-0 sm:px-6">
                            <CardTitle>Billing Summary</CardTitle>
                             {/* Financial summary — 2-col grid on mobile, flex-wrap on larger */}
                            <div className="grid grid-cols-2 sm:flex sm:flex-wrap justify-around pt-2 text-center gap-3">
                                {financials.discountAmount > 0 && (
                                    <div>
                                        <p className="text-lg sm:text-2xl font-bold text-muted-foreground line-through">₹{financials.baseBillable.toLocaleString()}</p>
                                        <p className="text-xs sm:text-sm text-muted-foreground">Base Billable</p>
                                    </div>
                                )}
                                {financials.discountAmount > 0 && (
                                    <div>
                                        <p className="text-lg sm:text-2xl font-bold text-red-600">-₹{financials.discountAmount.toLocaleString()}</p>
                                        <p className="text-xs sm:text-sm text-muted-foreground">Discount ({patient.discountType === 'percentage' ? `${patient.discountValue}%` : 'Fixed'})</p>
                                    </div>
                                )}
                                <div><p className="text-lg sm:text-2xl font-bold">₹{financials.totalBillable.toLocaleString()}</p><p className="text-xs sm:text-sm text-muted-foreground">Billable</p></div>
                                <div><p className="text-lg sm:text-2xl font-bold text-green-600">₹{financials.totalPaid.toLocaleString()}</p><p className="text-xs sm:text-sm text-muted-foreground">Paid</p></div>
                                <div className="col-span-2 sm:col-span-1"><p className="text-lg sm:text-2xl font-bold text-red-600">₹{financials.balanceDue.toLocaleString()}</p><p className="text-xs sm:text-sm text-muted-foreground">Balance Due</p></div>
                            </div>
                        </CardHeader>
                        <CardContent className="px-0 sm:px-6">
                            <div className="flex flex-wrap justify-end gap-2 mb-3">
                                <Button variant="outline" size="sm" className="text-xs h-8" onClick={(e) => { e.stopPropagation(); handleOpenDiscountDialog(patient); }}><Percent className="mr-1 h-3.5 w-3.5" />Discount</Button>
                                <Button variant="outline" size="sm" className="text-xs h-8" onClick={(e) => { e.stopPropagation(); handleOpenLinkDialog(patient); }}><Link2 className="mr-1 h-3.5 w-3.5" />Link Procedure</Button>
                            </div>
                            {/* Mobile-friendly procedure list */}
                            <div className="space-y-2 sm:hidden">
                                {(patient.linkedProcedures || []).map((proc, index) => {
                                    const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                                    const stepsTotal = subSteps.length;
                                    const stepsCompleted = subSteps.filter(s => s.completed).length;
                                    const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                                    const isExpanded = expandedBillingProcs[`${patient.id}-${index}`];

                                    return (
                                        <div key={index} className="py-2 border-b last:border-0 space-y-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-medium truncate">{proc.procedureName}</p>
                                                    <p className="text-xs text-muted-foreground">{proc.toothNumber ? `Tooth: ${proc.toothNumber} · ` : ''}Qty: {proc.quantity || 1}</p>
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <span className="text-sm font-semibold">₹{(proc.cost * (proc.quantity || 1)).toLocaleString()}</span>
                                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => {e.stopPropagation(); handleUnlinkProcedure(patient, index);}}><X className="h-3.5 w-3.5 text-destructive" /></Button>
                                                </div>
                                            </div>
                                            {stepsTotal > 0 && (
                                                <div className="pt-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setExpandedBillingProcs(prev => ({ ...prev, [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`] }))}
                                                        className="w-full text-left"
                                                    >
                                                        <div className="flex justify-between text-3xs text-muted-foreground font-medium">
                                                            <span className="flex items-center gap-1">
                                                                Sub-procedures: {stepsCompleted}/{stepsTotal} completed
                                                                {isExpanded ? <ChevronUp className="h-3 w-3 inline text-foreground" /> : <ChevronDown className="h-3 w-3 inline" />}
                                                            </span>
                                                            <span>{stepsPct}%</span>
                                                        </div>
                                                        <div className="w-full bg-muted rounded-full h-1 mt-0.5 overflow-hidden">
                                                            <div 
                                                                className={cn("h-full rounded-full transition-all", stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500")} 
                                                                style={{ width: `${stepsPct}%` }} 
                                                            />
                                                        </div>
                                                    </button>
                                                    {isExpanded && (
                                                        <div className="mt-2 space-y-1 pl-1 pr-1 pb-1">
                                                            {subSteps.map((s, sIdx) => {
                                                                const sDate = s.completedAt || (s.completed ? proc.date : undefined);
                                                                return (
                                                                    <div 
                                                                        key={sIdx}
                                                                        className={cn(
                                                                            "flex items-center justify-between gap-2 px-2 py-1 rounded border text-xs",
                                                                            s.completed ? "bg-emerald-500/10 border-emerald-500/30" : "bg-muted/30 border-border/40 text-muted-foreground"
                                                                        )}
                                                                    >
                                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                                            <Checkbox 
                                                                                checked={s.completed}
                                                                                onCheckedChange={() => handleTogglePatientSubProcedure(patient, index, sIdx)}
                                                                                className="h-3 w-3 shrink-0"
                                                                            />
                                                                            <span className={cn("truncate text-2xs font-medium", s.completed ? "text-foreground" : "text-muted-foreground")}>
                                                                                {s.name}
                                                                            </span>
                                                                        </div>
                                                                        <div className="shrink-0">
                                                                            {s.completed ? (
                                                                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                                                                    {formatSafeDate(sDate)}
                                                                                </span>
                                                                            ) : (
                                                                                <span className="text-3xs text-muted-foreground/60 italic">Pending</span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) && <p className="text-center text-muted-foreground py-4 text-sm">No procedures billed yet.</p>}
                            </div>
                            {/* Desktop table */}
                            <div className="hidden sm:block">
                                <Table>
                                    <TableHeader><TableRow><TableHead>Procedure</TableHead><TableHead>Progress</TableHead><TableHead>Qty</TableHead><TableHead className="text-right">Total Cost</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
                                    <TableBody>
                                        {(patient.linkedProcedures || []).map((proc, index) => {
                                            const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                                            const stepsTotal = subSteps.length;
                                            const stepsCompleted = subSteps.filter(s => s.completed).length;
                                            const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                                            const isExpanded = expandedBillingProcs[`${patient.id}-${index}`];

                                            return (
                                                <React.Fragment key={index}>
                                                    <TableRow className="group">
                                                        <TableCell className="font-medium">
                                                            <div className="flex items-center gap-1.5">
                                                                {stepsTotal > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setExpandedBillingProcs(prev => ({ ...prev, [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`] }))}
                                                                        className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                                                                        title="Toggle sub-procedure steps"
                                                                    >
                                                                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                                                    </button>
                                                                )}
                                                                <span>{proc.procedureName} {proc.toothNumber && `(${proc.toothNumber})`}</span>
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="max-w-[180px]">
                                                            {stepsTotal > 0 ? (
                                                                <div 
                                                                    className="cursor-pointer"
                                                                    onClick={() => setExpandedBillingProcs(prev => ({ ...prev, [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`] }))}
                                                                    title="Click to toggle sub-procedure dates"
                                                                >
                                                                    <div className="flex justify-between text-3xs text-muted-foreground font-medium">
                                                                        <span>{stepsCompleted}/{stepsTotal} steps</span>
                                                                        <span>{stepsPct}%</span>
                                                                    </div>
                                                                    <div className="w-full bg-muted rounded-full h-1.5 mt-0.5 overflow-hidden">
                                                                        <div 
                                                                            className={cn("h-full rounded-full transition-all", stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500")} 
                                                                            style={{ width: `${stepsPct}%` }} 
                                                                        />
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">-</span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell>{proc.quantity || 1}</TableCell>
                                                        <TableCell className="text-right">₹{(proc.cost * (proc.quantity || 1)).toLocaleString()}</TableCell>
                                                        <TableCell className="text-right"><Button variant="ghost" size="icon" onClick={(e) => {e.stopPropagation(); handleUnlinkProcedure(patient, index);}}><X className="h-4 w-4 text-destructive" /></Button></TableCell>
                                                    </TableRow>
                                                    {isExpanded && stepsTotal > 0 && (
                                                        <TableRow key={`${index}-expanded`} className="bg-muted/15 border-b">
                                                            <TableCell colSpan={5} className="py-2.5 px-6">
                                                                <div className="space-y-1.5">
                                                                    <div className="flex items-center justify-between text-2xs font-semibold uppercase text-muted-foreground">
                                                                        <span>Sub-procedures & Recorded Dates</span>
                                                                        <span className="normal-case">{stepsCompleted}/{stepsTotal} completed</span>
                                                                    </div>
                                                                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
                                                                        {subSteps.map((s, sIdx) => {
                                                                            const sDate = s.completedAt || (s.completed ? proc.date : undefined);
                                                                            return (
                                                                                <div 
                                                                                    key={sIdx}
                                                                                    className={cn(
                                                                                        "flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-xs",
                                                                                        s.completed ? "bg-emerald-500/10 border-emerald-500/30" : "bg-background/80 border-border/40 text-muted-foreground"
                                                                                    )}
                                                                                >
                                                                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                                                                        <Checkbox 
                                                                                            checked={s.completed}
                                                                                            onCheckedChange={() => handleTogglePatientSubProcedure(patient, index, sIdx)}
                                                                                            className="h-3.5 w-3.5 shrink-0"
                                                                                        />
                                                                                        <span className={cn("truncate font-medium text-2xs", s.completed ? "text-foreground" : "text-muted-foreground")}>
                                                                                            {s.name}
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="shrink-0 flex items-center gap-1">
                                                                                        {s.completed ? (
                                                                                            <span title={formatSafeDateTime(sDate)} className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded font-medium border border-emerald-300 dark:border-emerald-800">
                                                                                                <CalendarIcon className="h-2.5 w-2.5" />
                                                                                                {formatSafeDate(sDate)}
                                                                                            </span>
                                                                                        ) : (
                                                                                            <span className="text-3xs text-muted-foreground/60 italic">Pending</span>
                                                                                        )}
                                                                                        <DropdownMenu>
                                                                                            <DropdownMenuTrigger asChild>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
                                                                                                    title="More options"
                                                                                                >
                                                                                                    <MoreVertical className="h-3 w-3" />
                                                                                                </button>
                                                                                            </DropdownMenuTrigger>
                                                                                            <DropdownMenuContent align="end" className="text-xs">
                                                                                                <DropdownMenuItem
                                                                                                    className="text-destructive focus:text-destructive text-xs cursor-pointer gap-2"
                                                                                                    onClick={() => setSubStepToDelete({
                                                                                                        patient,
                                                                                                        procedureIndex: index,
                                                                                                        stepIndex: sIdx,
                                                                                                        stepName: s.name,
                                                                                                        procedureName: proc.procedureName,
                                                                                                    })}
                                                                                                >
                                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                                    <span>Delete subprocedure for this patient</span>
                                                                                                </DropdownMenuItem>
                                                                                            </DropdownMenuContent>
                                                                                        </DropdownMenu>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            </TableCell>
                                                        </TableRow>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                                {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) && <p className="text-center text-muted-foreground pt-4">No procedures billed yet.</p>}
                            </div>

                            {/* Previous Payment Transactions */}
                            <div className="mt-6 pt-5 border-t">
                                <div className="flex items-center justify-between mb-3">
                                    <h4 className="text-sm sm:text-base font-semibold flex items-center gap-2 text-foreground">
                                        <History className="h-4 w-4 text-primary" />
                                        Payment Transactions ({patientTransactions.length})
                                    </h4>
                                    <Button 
                                        variant="outline" 
                                        size="sm" 
                                        className="text-xs h-7 sm:h-8 gap-1.5"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenRecordPayment(patient, financials.balanceDue > 0 ? financials.balanceDue : undefined);
                                        }}
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Record Payment
                                    </Button>
                                </div>

                                {patientTransactions.length > 0 ? (
                                    <>
                                        {/* Mobile View */}
                                        <div className="space-y-2 sm:hidden">
                                            {patientTransactions.map((trans) => (
                                                <div key={trans.id} className="p-2.5 rounded-lg border bg-card/60 space-y-1.5 text-xs">
                                                    <div className="flex items-center justify-between">
                                                        <span className="font-semibold text-sm text-green-600">₹{trans.amount.toLocaleString()}</span>
                                                        <Badge variant="outline" className="text-3xs">{trans.paymentMethod || 'Other'}</Badge>
                                                    </div>
                                                    <div className="flex items-center justify-between text-muted-foreground text-3xs">
                                                        <span>{trans.paymentDate ? format(new Date(trans.paymentDate), 'dd/MM/yyyy') : 'N/A'}</span>
                                                        <span className="truncate max-w-[150px]">{trans.description || trans.category}</span>
                                                    </div>
                                                    <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-border/40">
                                                        <Button 
                                                            variant="ghost" 
                                                            size="sm" 
                                                            className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                                                            onClick={(e) => { e.stopPropagation(); handleOpenEditTransaction(trans); }}
                                                        >
                                                            <Pencil className="h-3 w-3 mr-1" /> Edit
                                                        </Button>
                                                        <Button 
                                                            variant="ghost" 
                                                            size="sm" 
                                                            className="h-6 px-2 text-xs text-destructive hover:text-destructive/90"
                                                            onClick={(e) => { e.stopPropagation(); setTransactionToDelete(trans); }}
                                                        >
                                                            <Trash2 className="h-3 w-3 mr-1" /> Delete
                                                        </Button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Desktop Table */}
                                        <div className="hidden sm:block">
                                            <Table>
                                                <TableHeader>
                                                    <TableRow>
                                                        <TableHead>Payment Date</TableHead>
                                                        <TableHead>Method</TableHead>
                                                        <TableHead>Category / Description</TableHead>
                                                        <TableHead className="text-right">Amount (₹)</TableHead>
                                                        <TableHead className="text-right">Actions</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {patientTransactions.map(trans => (
                                                        <TableRow key={trans.id} className="text-xs">
                                                            <TableCell className="font-medium">
                                                                {trans.paymentDate ? format(new Date(trans.paymentDate), 'dd/MM/yyyy') : 'N/A'}
                                                            </TableCell>
                                                            <TableCell>
                                                                <Badge variant="outline" className="text-3xs">{trans.paymentMethod || 'Other'}</Badge>
                                                            </TableCell>
                                                            <TableCell className="text-muted-foreground">
                                                                {trans.description ? (
                                                                    <span>{trans.description} <span className="text-3xs text-muted-foreground/70">({trans.category})</span></span>
                                                                ) : (
                                                                    trans.category
                                                                )}
                                                            </TableCell>
                                                            <TableCell className="text-right font-semibold text-green-600">
                                                                ₹{trans.amount.toLocaleString()}
                                                            </TableCell>
                                                            <TableCell className="text-right">
                                                                <div className="flex items-center justify-end gap-1">
                                                                    <Button 
                                                                        variant="ghost" 
                                                                        size="icon" 
                                                                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                                                        title="Edit Payment"
                                                                        onClick={(e) => { e.stopPropagation(); handleOpenEditTransaction(trans); }}
                                                                    >
                                                                        <Pencil className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                    <Button 
                                                                        variant="ghost" 
                                                                        size="icon" 
                                                                        className="h-7 w-7 text-destructive hover:text-destructive/90"
                                                                        title="Delete Payment"
                                                                        onClick={(e) => { e.stopPropagation(); setTransactionToDelete(trans); }}
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                </div>
                                                            </TableCell>
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    </>
                                ) : (
                                    <p className="text-center text-xs text-muted-foreground py-3 border rounded-md bg-muted/10">
                                        No payment transactions recorded for this patient yet.
                                    </p>
                                )}
                            </div>
                        </CardContent>
                     </Card>
                </TabsContent>
                <TabsContent value="prescriptions" className="mt-4">
                     <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
                        <CardHeader className="px-0 sm:px-6"><CardTitle>Prescription History</CardTitle></CardHeader>
                        <CardContent className="px-0 sm:px-6">
                            {patientPrescriptions.length > 0 ? (
                                <Table>
                                <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Medications</TableHead></TableRow></TableHeader>
                                <TableBody>
                                    {patientPrescriptions.map(presc => (
                                        <TableRow key={presc.id}>
                                            <TableCell>{format(new Date(presc.date), 'dd/MM/yyyy')}</TableCell>
                                            <TableCell>{presc.items.map(i => i.drugName).join(', ')}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                                </Table>
                            ) : <p className="text-center text-muted-foreground">No prescriptions found.</p>}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
  }

  const renderPatientList = () => {
    if (filteredPatients.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center text-center p-6 min-h-[150px]">
          <Users className="h-12 w-12 text-muted-foreground mb-4" />
          <p className="text-lg font-medium text-muted-foreground mb-2">No patients found.</p>
          <p className="text-sm text-muted-foreground mb-4">
            {searchQuery ? "Try adjusting your search." : `No patients in this category yet.`}
          </p>
        </div>
      );
    }
    
    return (
      <Accordion type="multiple" className="space-y-3">
        {filteredPatients.map((patient) => (
          <AccordionItem 
            value={patient.id} 
            key={patient.id} 
            className="border border-border/80 dark:border-border/60 rounded-xl bg-card shadow-xs overflow-hidden transition-all data-[state=open]:shadow-md data-[state=open]:border-primary/40 mb-3"
          >
            {/* Level 1: Primary Patient Summary Trigger */}
            <AccordionTrigger className="px-3.5 py-3 sm:px-4 sm:py-3.5 hover:no-underline w-full no-print hover:bg-muted/30 transition-colors">
              <div className="flex justify-between items-center w-full pr-2 text-left">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <Avatar className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 ring-1 ring-border">
                    <AvatarImage src={undefined} />
                    <AvatarFallback className="text-sm font-semibold bg-primary/10 text-primary">
                      {patient.firstName?.[0]}{patient.lastName?.[0]}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm sm:text-base text-foreground truncate">
                        {patient.firstName} {patient.lastName}
                      </span>
                      {patient.gender && (
                        <span className="hidden xs:inline-block text-2xs text-muted-foreground px-1.5 py-0.5 rounded bg-muted">
                          {patient.gender}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                      <span className="truncate">{patient.contactNumber || 'No phone'}</span>
                      {patient.dateOfBirth && (
                        <>
                          <span>&bull;</span>
                          <span className="truncate">{differenceInYears(new Date(), new Date(patient.dateOfBirth))} yrs</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  {patient.isConsult ? (
                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-2xs sm:text-xs">
                      Consult
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-2xs sm:text-xs hidden xs:inline-flex">
                      Primary
                    </Badge>
                  )}
                </div>
              </div>
            </AccordionTrigger>

            {/* Level 2: Expanded Details Container */}
            <AccordionContent className="p-2.5 sm:p-4 bg-muted/20 dark:bg-muted/10 border-t border-border/60">
              {renderPatientDetailView(patient)}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    );
  };
  
  const renderContent = () => {
    if (isLoading)
      return (
        <div className="flex items-center justify-center p-10">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="ml-4 text-muted-foreground">Loading patients...</p>
        </div>
      );

    if (noClinic)
      return <ClinicSetupAlert sectionName="Patients" />;

    if (error)
      return (
        <Alert variant="destructive">
          <ServerCrash className="h-5 w-5" />
          <AlertTitle>Database Error</AlertTitle>
          <ShadAlertDescription>{error}</ShadAlertDescription>
        </Alert>
      );

    if (!user)
      return (
        <div className="flex flex-col items-center justify-center text-center p-6 min-h-[150px] border rounded-lg bg-muted/30">
          <Users className="h-12 w-12 text-muted-foreground mb-4" />
          <p className="text-lg font-medium text-muted-foreground mb-2">Please log in.</p>
        </div>
      );
      
    return renderPatientList();
  };

  return (
    <div className="space-y-4 sm:space-y-8">
      <div className="space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center">
            <Users className="mr-2 sm:mr-3 h-7 w-7 sm:h-8 sm:w-8 text-special1" />
            Patient Management
          </h1>
          <Dialog open={isFormOpen} onOpenChange={(isOpen) => {
            if (!isOpen) {
              requestClosePatientForm();
            } else {
              setIsFormOpen(true);
            }
          }}>
          <DialogTrigger asChild>
            <Button onClick={openAddForm} disabled={!user || !clinicId} className="h-9 sm:h-10 text-xs sm:text-sm px-3 sm:px-4">
              <UserPlus className="mr-1.5 sm:mr-2 h-4 w-4" />
              <span className="sm:hidden">Add Patient</span>
              <span className="hidden sm:inline">Add New Patient</span>
            </Button>
          </DialogTrigger>
          <DialogContent 
            className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-3xl md:max-w-4xl max-h-[92vh] rounded-2xl sm:rounded-xl p-3 sm:p-6 flex flex-col gap-0 shadow-2xl border border-border/80 overflow-hidden"
            onPointerDownOutside={(e) => {
              if (isPatientFormDirty()) {
                e.preventDefault();
                requestClosePatientForm();
              }
            }}
            onCloseClick={(e) => {
              if (isPatientFormDirty()) {
                e.preventDefault();
                requestClosePatientForm();
              }
            }}
          >
            <DialogHeader className="px-1 pt-0.5 pb-2.5 sm:pb-4 border-b shrink-0">
              <DialogTitle className="text-base sm:text-xl font-bold">{editingPatientId ? 'Edit Patient Details' : 'Add New Patient'}</DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                Fill in the details for the patient record.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-1 sm:px-2 py-2.5 sm:py-4 space-y-3.5 sm:space-y-5">

                {/* Personal Details */}
                <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
                  <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                    <User className="h-3.5 w-3.5 text-primary" />
                    <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">Personal Details</h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                    <div className="space-y-1"><Label htmlFor="firstName" className="text-xs sm:text-sm font-medium">First Name *</Label><Input id="firstName" name="firstName" value={formData.firstName} onChange={handleInputChange} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="space-y-1"><Label htmlFor="lastName" className="text-xs sm:text-sm font-medium">Last Name *</Label><Input id="lastName" name="lastName" value={formData.lastName} onChange={handleInputChange} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                        <div className="space-y-1">
                            <Label htmlFor="dateOfBirth" className="text-xs sm:text-sm font-medium">Date of Birth *</Label>
                            <Popover><PopoverTrigger asChild>
                                <Button variant={"outline"} className={cn("w-full justify-start text-left font-normal h-8 sm:h-9 text-xs sm:text-sm",!formData.dateOfBirth && "text-muted-foreground")}>
                                <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />{formData.dateOfBirth ? format(new Date(formData.dateOfBirth), 'dd/MM/yyyy') : <span>Pick a date</span>}
                                </Button></PopoverTrigger><PopoverContent className="w-auto p-0"><Calendar mode="single" selected={formData.dateOfBirth ? new Date(formData.dateOfBirth) : undefined} onSelect={handleDateChange} captionLayout="dropdown-buttons" fromYear={1930} toYear={new Date().getFullYear()} initialFocus /></PopoverContent>
                            </Popover>
                        </div>
                        <div className="space-y-1"><Label htmlFor="age" className="text-xs sm:text-sm font-medium">or Age (in years)</Label><Input id="age" name="age" type="number" value={age} onChange={handleAgeChange} onBlur={handleAgeBlur} placeholder="e.g., 35" disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="gender" className="text-xs sm:text-sm font-medium">Gender *</Label>
                      <Select name="gender" value={formData.gender} onValueChange={handleSelectChange} disabled={isSubmitting}><SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm"><SelectValue placeholder="Select gender" /></SelectTrigger><SelectContent><SelectItem value="Male">Male</SelectItem><SelectItem value="Female">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select>
                    </div>
                    <div className="space-y-1"><Label htmlFor="contactNumber" className="text-xs sm:text-sm font-medium">Contact Number *</Label><Input id="contactNumber" name="contactNumber" value={formData.contactNumber} onChange={handleInputChange} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="space-y-1"><Label htmlFor="whatsappId" className="text-xs sm:text-sm font-medium">WhatsApp ID (Optional)</Label><Input id="whatsappId" name="whatsappId" value={formData.whatsappId || ''} onChange={handleInputChange} disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="space-y-1"><Label htmlFor="email" className="text-xs sm:text-sm font-medium">Email (Optional)</Label><Input id="email" name="email" type="email" value={formData.email || ''} onChange={handleInputChange} disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="address" className="text-xs sm:text-sm font-medium">Address (Optional)</Label><Textarea id="address" name="address" value={formData.address || ''} onChange={handleInputChange} disabled={isSubmitting} className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                    <div className="space-y-1"><Label htmlFor="occupation" className="text-xs sm:text-sm font-medium">Occupation (Optional)</Label><Input id="occupation" name="occupation" value={formData.occupation || ''} onChange={handleInputChange} disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                    <div className="space-y-1"><Label htmlFor="bloodGroup" className="text-xs sm:text-sm font-medium">Blood Group (Optional)</Label><Input id="bloodGroup" name="bloodGroup" value={formData.bloodGroup || ''} onChange={handleInputChange} disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                  </div>
                  <div className="flex items-start space-x-2 mt-3 pt-1"><Checkbox id="isConsult" checked={formData.isConsult} onCheckedChange={(checked) => setFormData(prev => ({ ...prev, isConsult: !!checked }))} /><div className="grid gap-1 leading-none"><Label htmlFor="isConsult" className="text-xs sm:text-sm cursor-pointer">This is a consultation patient from another clinic</Label></div></div>
                   {formData.isConsult && (<div className="space-y-1 pl-5 pt-2"><Label htmlFor="consultLocation" className="text-xs sm:text-sm font-medium">Consult Location / Clinic Name</Label><Input id="consultLocation" name="consultLocation" value={formData.consultLocation || ''} onChange={handleInputChange} placeholder="e.g., City General Hospital" className="h-8 sm:h-9 text-xs sm:text-sm" /></div>)}
                </div>

                {/* Medical & Dental History */}
                <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
                  <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                    <BriefcaseMedical className="h-3.5 w-3.5 text-primary" />
                    <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">Medical & Dental History</h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                    <div className="space-y-1"><Label htmlFor="allergies" className="text-xs sm:text-sm font-medium">Allergies (Optional)</Label><Textarea id="allergies" name="allergies" value={formData.allergies || ''} onChange={handleInputChange} disabled={isSubmitting} placeholder="e.g., Penicillin, Latex" className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                    <div className="space-y-1"><Label htmlFor="medicalHistory" className="text-xs sm:text-sm font-medium">Medical History (Optional)</Label><Textarea id="medicalHistory" name="medicalHistory" value={formData.medicalHistory || ''} onChange={handleInputChange} disabled={isSubmitting} placeholder="e.g., Diabetes, Hypertension" className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="dentalHistory" className="text-xs sm:text-sm font-medium">Dental History (Optional)</Label><Textarea id="dentalHistory" name="dentalHistory" value={formData.dentalHistory || ''} onChange={handleInputChange} disabled={isSubmitting} placeholder="e.g., Previous extractions, braces" className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                  </div>
                </div>

                {/* Diagnosis & Treatment Plan */}
                <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
                  <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                    <FileText className="h-3.5 w-3.5 text-primary" />
                    <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">Diagnosis & Treatment Plan</h4>
                  </div>
                  <div className="space-y-2.5 sm:space-y-3.5">
                    <div className="space-y-1"><Label htmlFor="diagnosis" className="text-xs sm:text-sm font-medium">Diagnosis</Label><Textarea id="diagnosis" name="diagnosis" value={formData.diagnosis || ''} onChange={handleInputChange} disabled={isSubmitting} className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                    <div className="space-y-1"><Label htmlFor="treatmentPlan" className="text-xs sm:text-sm font-medium">Treatment Plan</Label><Textarea id="treatmentPlan" name="treatmentPlan" value={formData.treatmentPlan || ''} onChange={handleInputChange} disabled={isSubmitting} className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>
                    
                    <div className="space-y-1.5 pt-1">
                      <Label className="text-xs sm:text-sm font-medium">Initial Dental Chart</Label>
                      <div className="border rounded-md p-1.5 sm:p-3 bg-slate-50/50 dark:bg-[#1C1C1C] overflow-hidden max-w-full">
                        <DentalChart
                          markedTeeth={formData.markedTeeth || []}
                          onTeethChange={(teeth) => setFormData(prev => ({ ...prev, markedTeeth: teeth }))}
                          stagedObservations={formData.stagedObservations || []}
                          onObservationsChange={(obs) => setFormData(prev => ({ ...prev, stagedObservations: obs }))}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Patient Files */}
                <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
                  <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                    <Upload className="h-3.5 w-3.5 text-primary" />
                    <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">Patient Files</h4>
                  </div>
                  <div className="space-y-3.5 sm:space-y-4">
                    {[
                      { type: 'photos', label: 'Patient Photos', desc: 'Max 5 MB per image. JPG, PNG, WebP.' },
                      { type: 'xrays', label: 'X-Rays / Radiographs', desc: 'Max 5 MB per image. JPG, PNG, DICOM.' },
                      { type: 'scans', label: 'Intraoral Scans', desc: 'Max 20 MB per file. PLY, OBJ, STL.' }
                    ].map(({ type, label, desc }) => {
                      const fileType = type as 'photos' | 'xrays' | 'scans';
                      const existingUrls = (formData[fileType] as unknown as string[]) || [];
                      const pendingTypeUrls = pendingUrls[fileType] || [];
                      
                      return (
                        <div key={fileType} className="space-y-2 p-2 sm:p-3 rounded-lg bg-muted/20 border border-border/50">
                          <div className="flex items-center justify-between">
                            <h5 className="text-xs sm:text-sm font-semibold text-foreground">{label}</h5>
                            <span className="text-2xs text-muted-foreground">{desc}</span>
                          </div>
                          {/* Existing files */}
                          {existingUrls.length > 0 && (
                              <div className="space-y-1">
                                  <Label className="text-2xs text-muted-foreground font-semibold uppercase">Saved files</Label>
                                  <div className="flex flex-wrap gap-1.5">
                                      {existingUrls.map((url, i) => (
                                          <div key={i} className="relative group w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden border border-border bg-muted">
                                              <img src={url} alt={`${label} ${i + 1}`} className="w-full h-full object-cover" />
                                              <button
                                                  type="button"
                                                  onClick={() => removeExistingFile(i, fileType)}
                                                  className="absolute top-0.5 right-0.5 bg-destructive text-destructive-foreground rounded-full p-0.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                                              >
                                                  <X className="h-3 w-3" />
                                              </button>
                                          </div>
                                      ))}
                                  </div>
                              </div>
                          )}
                          {/* Pending files */}
                          {pendingTypeUrls.length > 0 && (
                              <div className="space-y-1">
                                  <Label className="text-2xs text-muted-foreground font-semibold uppercase">New files (unsaved)</Label>
                                  <div className="flex flex-wrap gap-1.5">
                                      {pendingTypeUrls.map((url, i) => (
                                          <div key={i} className="relative group w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden border-2 border-dashed border-primary/40 bg-muted">
                                              <img src={url} alt={`New ${label} ${i + 1}`} className="w-full h-full object-cover" />
                                              <button
                                                  type="button"
                                                  onClick={() => removePendingFile(i, fileType)}
                                                  className="absolute top-0.5 right-0.5 bg-destructive text-destructive-foreground rounded-full p-0.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                                              >
                                                  <X className="h-3 w-3" />
                                              </button>
                                          </div>
                                      ))}
                                  </div>
                              </div>
                          )}
                          {/* Upload button */}
                          <input
                              id={`${fileType}-upload-input`}
                              type="file"
                              accept={fileType === 'scans' ? '.ply,.obj,.stl' : 'image/*,.dicom'}
                              multiple
                              className="hidden"
                              onChange={(e) => handleFileSelect(e, fileType)}
                          />
                          <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                  if (Capacitor.isNativePlatform() && fileType !== 'scans') {
                                      handleNativeFilePicker('form', fileType);
                                  } else {
                                      document.getElementById(`${fileType}-upload-input`)?.click();
                                  }
                              }}
                              className="gap-1.5 h-7 sm:h-8 text-xs px-2.5"
                          >
                              <ImagePlus className="h-3.5 w-3.5" />
                              Add {fileType}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <DialogFooter className="px-1 pt-2.5 pb-0.5 border-t shrink-0 flex flex-row items-center justify-end gap-2 bg-background">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => requestClosePatientForm()}>Cancel</Button>
                <Button type="submit" size="sm" className="h-8 text-xs" disabled={isSubmitting}>{isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}{isSubmitting ? "Saving..." : (editingPatientId ? "Save Changes" : "Add Patient")}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Sort By Dropdown placed below header on the left side */}
      <div className="flex items-center justify-start pt-3.5 sm:pt-5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 bg-background shadow-xs hover:bg-muted/60">
              <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Sort by: {sortLabels[sortBy]}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">Sort Patients</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSortBy('date-desc')} className="text-xs flex items-center justify-between cursor-pointer">
              <span>Date Added (Newest first)</span>
              {sortBy === 'date-desc' && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSortBy('date-asc')} className="text-xs flex items-center justify-between cursor-pointer">
              <span>Date Added (Oldest first)</span>
              {sortBy === 'date-asc' && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSortBy('name-asc')} className="text-xs flex items-center justify-between cursor-pointer">
              <span>Name (A to Z)</span>
              {sortBy === 'name-asc' && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSortBy('name-desc')} className="text-xs flex items-center justify-between cursor-pointer">
              <span>Name (Z to A)</span>
              {sortBy === 'name-desc' && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
      
      <Dialog open={isLinkDialogOpen} onOpenChange={(open) => {
        if (!open) {
          setPatientToLink(null);
          setProceduresToLink([]);
          setToothNumberToLink('');
          setQuantityToLink(1);
        }
        setIsLinkDialogOpen(open);
      }}>
        <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-3.5 sm:p-6 no-print">
          <DialogHeader><DialogTitle className="text-base sm:text-lg">Link Procedures to {patientToLink?.firstName}</DialogTitle></DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <Label>Select Procedures</Label>
               <Command>
                <CommandInput placeholder="Search procedures..." />
                <CommandList className="max-h-[200px] overflow-y-auto">
                  <CommandEmpty>No procedures found.</CommandEmpty>
                  <CommandGroup>
                  {procedures.map((p) => {
                    const isSelected = proceduresToLink.includes(p.id);
                    return (
                    <CommandItem key={p.id} value={`${p.name.toLowerCase()} ${String(p.cost).toLowerCase()}`} onSelect={() => { if (isSelected) {setProceduresToLink(prev => prev.filter(id => id !== p.id));} else {setProceduresToLink(prev => [...prev, p.id]);}}}>
                         <div className={cn("mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary", isSelected ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible")}><Check className="h-4 w-4" /></div>
                        <div className="flex-1">{p.name}</div>
                        <div className="text-muted-foreground">₹{p.cost}</div>
                      </CommandItem>
                    )})}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
            <div className="space-y-2"><Label htmlFor="toothNumberToLink">Tooth Number / Notes (Optional)</Label><Input id="toothNumberToLink" value={toothNumberToLink} onChange={(e) => setToothNumberToLink(e.target.value)} placeholder="e.g., 14, 25 or notes" /></div>
            <div className="space-y-2"><Label htmlFor="quantityToLink">Quantity</Label><Input id="quantityToLink" type="number" value={quantityToLink} onChange={(e) => setQuantityToLink(parseInt(e.target.value) || 1)} min="1" /></div>
          </div>
          <DialogFooter><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button onClick={handleLinkProcedure} disabled={proceduresToLink.length === 0}>Link Procedure(s)</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
        <CardContent className="px-0 sm:px-6 pt-1 sm:pt-6">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <div className="flex justify-center no-print">
                <TabsList className="h-9 sm:h-10">
                    <TabsTrigger value="primary" className="text-xs sm:text-sm px-3 sm:px-4">Primary Patients</TabsTrigger>
                    <TabsTrigger value="consults" className="text-xs sm:text-sm px-3 sm:px-4">Consult Patients</TabsTrigger>
                </TabsList>
            </div>
            <div className="relative pt-3 sm:pt-4 no-print">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search by name or contact number..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9 sm:pl-10 h-9 sm:h-10 text-sm" />
            </div>
            <TabsContent value="primary" className="mt-3 sm:mt-4">{renderContent()}</TabsContent>
            <TabsContent value="consults" className="mt-3 sm:mt-4">{renderContent()}</TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={isDiscountDialogOpen} onOpenChange={setIsDiscountDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Apply Discount</DialogTitle>
            <DialogDescription>
              Apply an overall discount to {discountPatient?.firstName} {discountPatient?.lastName}&apos;s total billable amount.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Discount Type</Label>
              <Select
                value={discountType}
                onValueChange={(val: 'fixed' | 'percentage') => setDiscountType(val)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fixed">Fixed Amount (₹)</SelectItem>
                  <SelectItem value="percentage">Percentage (%)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>
                {discountType === 'fixed' ? 'Discount Amount (₹)' : 'Discount Percentage (%)'}
              </Label>
              <Input
                type="number"
                value={discountValueState}
                onChange={(e) => setDiscountValueState(e.target.value)}
                min="0"
                max={discountType === 'percentage' ? '100' : undefined}
                placeholder={discountType === 'fixed' ? 'e.g. 500' : 'e.g. 10'}
              />
            </div>
            {discountPatient && (() => {
              const baseBillable = discountPatient.linkedProcedures?.reduce((acc, proc) => acc + (proc.cost * (proc.quantity || 1)), 0) || 0;
              return (
                <div className="bg-muted p-3 rounded-lg text-xs space-y-1 border">
                  <div className="flex justify-between">
                    <span>Base Billable:</span>
                    <span className="font-semibold">₹{baseBillable.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Applied Discount:</span>
                    <span className="font-semibold text-red-600">
                      - ₹{(() => {
                        const val = parseFloat(discountValueState) || 0;
                        if (discountType === 'percentage') {
                          return (baseBillable * val / 100).toLocaleString();
                        }
                        return val.toLocaleString();
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-muted-foreground/20 pt-1 font-semibold text-sm">
                    <span>New Total Billable:</span>
                    <span>
                      ₹{(() => {
                        const val = parseFloat(discountValueState) || 0;
                        const disc = discountType === 'percentage' ? (baseBillable * val / 100) : val;
                        return Math.max(0, baseBillable - disc).toLocaleString();
                      })()}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDiscountDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleApplyDiscount}>
              Apply Discount
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!previewFile} onOpenChange={(open) => !open && setPreviewFile(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden bg-black/90 border-none no-print">
          <DialogTitle className="sr-only">Photo Preview</DialogTitle>
          <div className="relative w-full h-[80vh] flex items-center justify-center">
            {previewFile && (
              <img src={previewFile.url} alt="Preview" className="max-w-full max-h-full object-contain" />
            )}
            <Button
              variant="destructive"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 w-64 shadow-xl"
              onClick={handleDeleteExistingFile}
            >
              <Trash2 className="h-4 w-4 mr-2" /> Delete Photo
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog to Delete Sub-procedure for this patient */}
      <AlertDialog open={!!subStepToDelete} onOpenChange={(open) => { if (!open) setSubStepToDelete(null); }}>
        <AlertDialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base sm:text-lg">Delete subprocedure for this patient?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-semibold text-foreground">"{subStepToDelete?.stepName}"</span> from {subStepToDelete?.patient?.firstName} {subStepToDelete?.patient?.lastName}'s {subStepToDelete?.procedureName} record? This step will be removed specifically for this patient.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel onClick={() => setSubStepToDelete(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={confirmDeletePatientSubProcedure}
            >
              Delete Subprocedure
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Payment Transaction Dialog */}
      <Dialog open={isEditTransactionOpen} onOpenChange={(open) => { if (!open) { setIsEditTransactionOpen(false); setTransactionToEdit(null); } }}>
        <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg flex items-center gap-2">
              <Pencil className="h-4 w-4 text-primary" />
              Edit Payment Transaction
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Modify the payment amount, date, method, or notes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 py-3 text-xs sm:text-sm">
            <div className="space-y-1">
              <Label htmlFor="edit-trans-amount" className="text-xs font-medium">Amount (₹) *</Label>
              <Input
                id="edit-trans-amount"
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 500"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-date" className="text-xs font-medium">Payment Date *</Label>
              <Input
                id="edit-trans-date"
                type="date"
                value={editPaymentDate}
                onChange={(e) => setEditPaymentDate(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-method" className="text-xs font-medium">Payment Method</Label>
              <Select
                value={editPaymentMethod}
                onValueChange={(val: PaymentMethod) => setEditPaymentMethod(val)}
                disabled={isSubmittingTransaction}
              >
                <SelectTrigger id="edit-trans-method" className="h-9 text-xs sm:text-sm">
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent>
                  {paymentMethodsList.map((m) => (
                    <SelectItem key={m} value={m}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-category" className="text-xs font-medium">Category</Label>
              <Select
                value={editCategory}
                onValueChange={(val: TransactionCategory) => setEditCategory(val)}
                disabled={isSubmittingTransaction}
              >
                <SelectTrigger id="edit-trans-category" className="h-9 text-xs sm:text-sm">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {paymentCategoriesList.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-desc" className="text-xs font-medium">Description / Notes (Optional)</Label>
              <Input
                id="edit-trans-desc"
                placeholder="e.g. Tooth 14 filling payment"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
          </div>
          <DialogFooter className="flex flex-row justify-end gap-2 pt-2 border-t">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmittingTransaction}
              onClick={() => { setIsEditTransactionOpen(false); setTransactionToEdit(null); }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSubmittingTransaction}
              onClick={handleSaveEditTransaction}
            >
              {isSubmittingTransaction && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog open={isRecordPaymentOpen} onOpenChange={(open) => { if (!open) { setIsRecordPaymentOpen(false); setRecordPaymentPatient(null); } }}>
        <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-primary" />
              Record Payment
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Record a payment transaction for {recordPaymentPatient?.firstName} {recordPaymentPatient?.lastName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 py-3 text-xs sm:text-sm">
            <div className="space-y-1">
              <Label htmlFor="record-trans-amount" className="text-xs font-medium">Amount (₹) *</Label>
              <Input
                id="record-trans-amount"
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 500"
                value={recordAmount}
                onChange={(e) => setRecordAmount(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-date" className="text-xs font-medium">Payment Date *</Label>
              <Input
                id="record-trans-date"
                type="date"
                value={recordPaymentDate}
                onChange={(e) => setRecordPaymentDate(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-method" className="text-xs font-medium">Payment Method</Label>
              <Select
                value={recordPaymentMethod}
                onValueChange={(val: PaymentMethod) => setRecordPaymentMethod(val)}
                disabled={isSubmittingTransaction}
              >
                <SelectTrigger id="record-trans-method" className="h-9 text-xs sm:text-sm">
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent>
                  {paymentMethodsList.map((m) => (
                    <SelectItem key={m} value={m}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-category" className="text-xs font-medium">Category</Label>
              <Select
                value={recordCategory}
                onValueChange={(val: TransactionCategory) => setRecordCategory(val)}
                disabled={isSubmittingTransaction}
              >
                <SelectTrigger id="record-trans-category" className="h-9 text-xs sm:text-sm">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {paymentCategoriesList.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-desc" className="text-xs font-medium">Description / Notes (Optional)</Label>
              <Input
                id="record-trans-desc"
                placeholder="e.g. Partial payment for filling"
                value={recordDescription}
                onChange={(e) => setRecordDescription(e.target.value)}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
          </div>
          <DialogFooter className="flex flex-row justify-end gap-2 pt-2 border-t">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmittingTransaction}
              onClick={() => { setIsRecordPaymentOpen(false); setRecordPaymentPatient(null); }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSubmittingTransaction}
              onClick={handleSaveRecordPayment}
            >
              {isSubmittingTransaction && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog to Delete Payment Transaction */}
      <AlertDialog open={!!transactionToDelete} onOpenChange={(open) => { if (!open) setTransactionToDelete(null); }}>
        <AlertDialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base sm:text-lg">Delete Payment Transaction?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground">
              Are you sure you want to delete this payment of <span className="font-semibold text-foreground">₹{transactionToDelete?.amount?.toLocaleString()}</span> recorded on {transactionToDelete?.paymentDate ? format(new Date(transactionToDelete.paymentDate), 'dd/MM/yyyy') : 'this date'}? This will update the patient's paid amount and balance due.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel disabled={isSubmittingTransaction} onClick={() => setTransactionToDelete(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isSubmittingTransaction}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleConfirmDeleteTransaction}
            >
              {isSubmittingTransaction && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Delete Payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
