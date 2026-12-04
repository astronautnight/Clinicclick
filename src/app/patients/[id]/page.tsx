'use client';

import React, { useState, useEffect, type ChangeEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { deletePatient, updatePatient, uploadPatientFile, deletePatientPhoto } from "@/services/patient-service";
import { updateTransaction, deleteTransaction, addTransaction } from "@/services/transaction-service";
import { useUser, useFirestore } from "@/firebase";
import { ClinicSetupAlert } from "@/components/ClinicSetupAlert";
import { PatientFormDialog } from "@/components/patients/patient-form-dialog";
import { Capacitor } from "@capacitor/core";
import { Camera as CapacitorCamera } from "@capacitor/camera";
import { Filesystem } from "@capacitor/filesystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { DentalChart } from "@/components/dental-chart";
import { Alert, AlertTitle, AlertDescription as ShadAlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Loader2,
  Trash2,
  ServerCrash,
  Users,
  Pencil,
  Link2,
  X,
  MapPin,
  Check,
  CalendarIcon,
  Upload,
  BriefcaseMedical,
  Wallet,
  FileText,
  Printer,
  Percent,
  Camera,
  Phone,
  Mail,
  MessageSquare,
  User,
  Activity,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Plus,
  MoreVertical,
  History,
  PlusCircle,
  ArrowLeft,
  Droplets,
  Briefcase,
} from "lucide-react";
import type { Patient, MarkedTooth, Procedure, LinkedProcedure, Transaction, Prescription, PaymentMethod, TransactionCategory } from "@/types";
import { getPresetSubProcedures, reconcileSubProcedures } from "@/lib/procedure-presets";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";
import { format, differenceInYears } from "date-fns";
import { cn } from "@/lib/utils";

const paymentMethodsList: PaymentMethod[] = ["Cash", "Card", "UPI", "Bank Transfer", "Other"];
const paymentCategoriesList: TransactionCategory[] = [
  "Procedure Payment",
  "Consultation Fee",
  "Lab Charges",
  "Miscellaneous Income",
];

function isPatient(docData: any): docData is Omit<Patient, "id"> {
  return (
    docData &&
    "firstName" in docData &&
    "lastName" in docData &&
    "dateOfBirth" in docData &&
    "gender" in docData &&
    "contactNumber" in docData
  );
}

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const patientId = params?.id;

  const { user, clinicId, loading, clinicLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const noClinic = user && !clinicId && !loading && !clinicLoading;

  const [patient, setPatient] = useState<Patient | null>(null);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showAllDetails, setShowAllDetails] = useState(true);
  const [activeDetailTab, setActiveDetailTab] = useState("procedures");
  const [expandedBillingProcs, setExpandedBillingProcs] = useState<Record<string, boolean>>({});

  // Edit patient form dialog
  const [isEditFormOpen, setIsEditFormOpen] = useState(false);

  // Link procedure dialog
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [proceduresToLink, setProceduresToLink] = useState<string[]>([]);
  const [toothNumberToLink, setToothNumberToLink] = useState("");
  const [quantityToLink, setQuantityToLink] = useState(1);

  // Discount dialog
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("fixed");
  const [discountValueState, setDiscountValueState] = useState<string>("");
  const [isDiscountDialogOpen, setIsDiscountDialogOpen] = useState(false);

  // Payment transaction states
  const [transactionToEdit, setTransactionToEdit] = useState<Transaction | null>(null);
  const [isEditTransactionOpen, setIsEditTransactionOpen] = useState(false);
  const [editAmount, setEditAmount] = useState<string>("");
  const [editPaymentDate, setEditPaymentDate] = useState<string>("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>("Cash");
  const [editCategory, setEditCategory] = useState<TransactionCategory>("Procedure Payment");
  const [editDescription, setEditDescription] = useState<string>("");
  const [isSubmittingTransaction, setIsSubmittingTransaction] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);

  const [isRecordPaymentOpen, setIsRecordPaymentOpen] = useState(false);
  const [recordAmount, setRecordAmount] = useState<string>("");
  const [recordPaymentDate, setRecordPaymentDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [recordPaymentMethod, setRecordPaymentMethod] = useState<PaymentMethod>("Cash");
  const [recordCategory, setRecordCategory] = useState<TransactionCategory>("Procedure Payment");
  const [recordDescription, setRecordDescription] = useState<string>("");

  // File upload / preview states
  const [uploadingFileType, setUploadingFileType] = useState<"photos" | "xrays" | "scans" | null>(null);
  const [previewFile, setPreviewFile] = useState<{ url: string; type: "photos" | "xrays" | "scans"; index: number } | null>(null);

  // Sub-procedure delete confirmation
  const [subStepToDelete, setSubStepToDelete] = useState<{
    procedureIndex: number;
    stepIndex: number;
    stepName: string;
    procedureName: string;
  } | null>(null);

  const formatSafeDate = (dateVal?: string | Date) => {
    if (!dateVal) return "";
    try {
      const d = typeof dateVal === "string" ? new Date(dateVal) : dateVal;
      if (isNaN(d.getTime())) return String(dateVal);
      return format(d, "dd MMM yyyy");
    } catch {
      return String(dateVal);
    }
  };

  const formatSafeDateTime = (dateVal?: string | Date) => {
    if (!dateVal) return "";
    try {
      const d = typeof dateVal === "string" ? new Date(dateVal) : dateVal;
      if (isNaN(d.getTime())) return String(dateVal);
      return format(d, "dd MMM yyyy, hh:mm a");
    } catch {
      return String(dateVal);
    }
  };

  useEffect(() => {
    if (!user || !db || !clinicId || !patientId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const patientDocRef = doc(db, "clinics", clinicId, "patients", patientId);
    const unsubscribePatient = onSnapshot(
      patientDocRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (isPatient(data)) {
            setPatient({
              id: snap.id,
              ...data,
              createdAt: (data as any).createdAt?.toDate?.() || data.createdAt,
              updatedAt: (data as any).updatedAt?.toDate?.() || data.updatedAt,
            } as Patient);
          } else {
            setPatient(null);
          }
        } else {
          setPatient(null);
        }
        setIsLoading(false);
        setError(null);
      },
      (err) => {
        const permissionError = new FirestorePermissionError({
          path: patientDocRef.path,
          operation: "get",
        });
        errorEmitter.emit("permission-error", permissionError);
        console.error("Firestore Error on patient snapshot:", err);
        setError("Failed to fetch patient record. Check permissions.");
        setIsLoading(false);
      }
    );

    const proceduresColRef = collection(db, "clinics", clinicId, "procedures");
    const unsubscribeProcedures = onSnapshot(
      proceduresColRef,
      (snapshot) => {
        const fetchedProcedures: Procedure[] = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as Procedure)
        );
        setProcedures(fetchedProcedures.sort((a, b) => a.name.localeCompare(b.name)));
      },
      (err) => console.warn("Could not fetch procedures:", err)
    );

    const transactionsColRef = collection(db, "clinics", clinicId, "transactions");
    const unsubTransactions = onSnapshot(
      transactionsColRef,
      (snapshot) => {
        setTransactions(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction)));
      },
      (err) => console.warn("Could not fetch transactions:", err)
    );

    const prescriptionsColRef = collection(db, "clinics", clinicId, "prescriptions");
    const unsubPrescriptions = onSnapshot(
      prescriptionsColRef,
      (snapshot) => {
        setPrescriptions(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Prescription)));
      },
      (err) => console.warn("Could not fetch prescriptions:", err)
    );

    return () => {
      unsubscribePatient();
      unsubscribeProcedures();
      unsubTransactions();
      unsubPrescriptions();
    };
  }, [user, db, clinicId, patientId]);

  const handleDeletePatient = async () => {
    if (!user || !db || !patient?.id || !clinicId) return;
    const success = await deletePatient(clinicId, patient.id);
    if (success) {
      toast({
        title: "Patient Deleted",
        description: `${patient.firstName} ${patient.lastName} deleted.`,
      });
      router.push("/patients");
    } else {
      toast({
        title: "Error",
        description: "Could not delete patient. Check security rules.",
        variant: "destructive",
      });
    }
  };

  const handleTeethChange = async (teeth: MarkedTooth[]) => {
    if (!clinicId || !patient) return;
    await updatePatient(clinicId, patient.id, { markedTeeth: teeth });
  };

  const handleObservationsChange = async (observations: string[]) => {
    if (!clinicId || !patient) return;
    const success = await updatePatient(clinicId, patient.id, { stagedObservations: observations });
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

  const handleTogglePatientSubProcedure = async (procedureIndex: number, stepIndex: number) => {
    if (!clinicId || !patient) return;
    const currentProcedures = patient.linkedProcedures || [];
    const targetProc = currentProcedures[procedureIndex];
    if (!targetProc) return;

    const currentSteps = reconcileSubProcedures(targetProc.subProcedures, targetProc.procedureName);
    const updatedSteps = currentSteps.map((step, idx) => {
      if (idx !== stepIndex) return step;
      const nextCompleted = !step.completed;
      if (nextCompleted) {
        return { ...step, completed: true, completedAt: new Date().toISOString() };
      } else {
        const { completedAt, ...rest } = step;
        return { ...rest, completed: false };
      }
    });

    const updatedProcedures = [...currentProcedures];
    updatedProcedures[procedureIndex] = { ...targetProc, subProcedures: updatedSteps };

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

  const confirmDeletePatientSubProcedure = async () => {
    if (!clinicId || !patient || !subStepToDelete) return;
    const { procedureIndex, stepIndex, stepName } = subStepToDelete;
    const currentProcedures = patient.linkedProcedures || [];
    const targetProc = currentProcedures[procedureIndex];
    if (!targetProc) return;

    const currentSteps = reconcileSubProcedures(targetProc.subProcedures, targetProc.procedureName);
    const updatedSteps = currentSteps.map((step, idx) => {
      if (idx === stepIndex) {
        const { completedAt, ...rest } = step;
        return { ...rest, completed: false, isDeleted: true };
      }
      return step;
    });

    const updatedProcedures = [...currentProcedures];
    updatedProcedures[procedureIndex] = { ...targetProc, subProcedures: updatedSteps };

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

  const handleLinkProcedure = async () => {
    if (!patient || proceduresToLink.length === 0 || !user || !clinicId) {
      toast({ title: "Error", description: "Please select at least one procedure.", variant: "destructive" });
      return;
    }

    const newLinkedProcedures: LinkedProcedure[] = proceduresToLink
      .map((procId) => {
        const proc = procedures.find((p) => p.id === procId);
        if (!proc) return null;
        const presetNames = getPresetSubProcedures(proc.name);
        return {
          procedureId: proc.id,
          procedureName: proc.name,
          cost: proc.cost,
          quantity: quantityToLink || 1,
          toothNumber: toothNumberToLink || "",
          date: new Date().toISOString().split("T")[0],
          ...(presetNames.length > 0
            ? { subProcedures: presetNames.map((name) => ({ name, completed: false })) }
            : {}),
        };
      })
      .filter(Boolean) as LinkedProcedure[];

    const existingProcedures = patient.linkedProcedures || [];
    const updatedProcedures = [...existingProcedures, ...newLinkedProcedures];

    const success = await updatePatient(clinicId, patient.id, { linkedProcedures: updatedProcedures });
    if (success) {
      toast({
        title: "Procedures Linked",
        description: `${newLinkedProcedures.length} procedure(s) linked to ${patient.firstName}.`,
      });
      setIsLinkDialogOpen(false);
      setProceduresToLink([]);
      setToothNumberToLink("");
      setQuantityToLink(1);
    } else {
      toast({ title: "Error", description: "Failed to link procedures.", variant: "destructive" });
    }
  };

  const handleUnlinkProcedure = async (procedureIndex: number) => {
    if (!user || !clinicId || !patient) return;
    const updatedProcedures = (patient.linkedProcedures || []).filter((_, i) => i !== procedureIndex);
    const success = await updatePatient(clinicId, patient.id, { linkedProcedures: updatedProcedures });
    if (success) {
      toast({ title: "Procedure Unlinked", description: "Procedure removed from patient record." });
    } else {
      toast({ title: "Error", description: "Failed to unlink procedure.", variant: "destructive" });
    }
  };

  const handleOpenDiscountDialog = () => {
    if (!patient) return;
    setDiscountType(patient.discountType || "fixed");
    setDiscountValueState(patient.discountValue !== undefined ? String(patient.discountValue) : "");
    setIsDiscountDialogOpen(true);
  };

  const handleApplyDiscount = async () => {
    if (!patient || !clinicId) return;
    const val = parseFloat(discountValueState) || 0;
    if (val < 0) {
      toast({ title: "Invalid Value", description: "Discount cannot be negative.", variant: "destructive" });
      return;
    }
    if (discountType === "percentage" && val > 100) {
      toast({ title: "Invalid Percentage", description: "Percentage cannot exceed 100%.", variant: "destructive" });
      return;
    }

    const success = await updatePatient(clinicId, patient.id, {
      discountType,
      discountValue: val,
    });

    if (success) {
      toast({ title: "Discount Applied", description: `Discount updated for ${patient.firstName}.` });
      setIsDiscountDialogOpen(false);
    } else {
      toast({ title: "Error", description: "Could not apply discount to patient.", variant: "destructive" });
    }
  };

  const handleOpenEditTransaction = (trans: Transaction) => {
    setTransactionToEdit(trans);
    setEditAmount(String(trans.amount || ""));
    setEditPaymentDate(trans.paymentDate || trans.date || new Date().toISOString().split("T")[0]);
    setEditPaymentMethod(trans.paymentMethod || "Cash");
    setEditCategory(trans.category || "Procedure Payment");
    setEditDescription(trans.description || "");
    setIsEditTransactionOpen(true);
  };

  const handleSaveEditTransaction = async () => {
    if (!clinicId || !transactionToEdit) return;
    const numericAmount = parseFloat(editAmount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      toast({ title: "Invalid Amount", description: "Please enter a valid positive amount.", variant: "destructive" });
      return;
    }

    setIsSubmittingTransaction(true);
    try {
      const success = await updateTransaction(clinicId, transactionToEdit.id, {
        amount: numericAmount,
        paymentDate: editPaymentDate,
        date: editPaymentDate,
        paymentMethod: editPaymentMethod,
        category: editCategory,
        description: editDescription,
      });

      if (success) {
        toast({ title: "Payment Updated", description: "The payment transaction has been updated." });
        setIsEditTransactionOpen(false);
        setTransactionToEdit(null);
      } else {
        toast({ title: "Update Failed", description: "Could not update transaction.", variant: "destructive" });
      }
    } finally {
      setIsSubmittingTransaction(false);
    }
  };

  const handleConfirmDeleteTransaction = async () => {
    if (!clinicId || !transactionToDelete) return;
    setIsSubmittingTransaction(true);
    try {
      const success = await deleteTransaction(clinicId, transactionToDelete.id);
      if (success) {
        toast({ title: "Payment Deleted", description: "The payment transaction has been deleted." });
        setTransactionToDelete(null);
      } else {
        toast({ title: "Delete Failed", description: "Could not delete transaction.", variant: "destructive" });
      }
    } finally {
      setIsSubmittingTransaction(false);
    }
  };

  const handleOpenRecordPayment = (defaultAmount?: number) => {
    if (!patient) return;
    setRecordAmount(defaultAmount && defaultAmount > 0 ? String(defaultAmount) : "");
    setRecordPaymentDate(new Date().toISOString().split("T")[0]);
    setRecordPaymentMethod("Cash");
    setRecordCategory("Procedure Payment");
    setRecordDescription("");
    setIsRecordPaymentOpen(true);
  };

  const handleSaveRecordPayment = async () => {
    if (!clinicId || !patient) return;
    const numericAmount = parseFloat(recordAmount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      toast({ title: "Invalid Amount", description: "Please enter a valid positive amount.", variant: "destructive" });
      return;
    }

    setIsSubmittingTransaction(true);
    try {
      const id = await addTransaction(clinicId, {
        patientId: patient.id,
        patientName: `${patient.firstName} ${patient.lastName}`,
        amount: numericAmount,
        type: "Earning",
        category: recordCategory,
        paymentMethod: recordPaymentMethod,
        paymentDate: recordPaymentDate,
        date: recordPaymentDate,
        description: recordDescription || `Payment from ${patient.firstName} ${patient.lastName}`,
      });

      if (id) {
        toast({ title: "Payment Recorded", description: `₹${numericAmount.toLocaleString()} payment added.` });
        setIsRecordPaymentOpen(false);
      } else {
        toast({ title: "Error", description: "Could not record payment.", variant: "destructive" });
      }
    } finally {
      setIsSubmittingTransaction(false);
    }
  };

  const handleCardFileSelect = async (e: ChangeEvent<HTMLInputElement>, fileType: "photos" | "xrays" | "scans") => {
    if (!user || !clinicId || !patient) return;
    const files = Array.from(e.target.files || []);
    const validFiles = files.filter((f) => {
      if (f.size > 20 * 1024 * 1024) {
        toast({ title: "File too large", description: `"${f.name}" exceeds the 20 MB limit.`, variant: "destructive" });
        return false;
      }
      if (fileType !== "scans" && !f.type.startsWith("image/") && !f.name.endsWith(".dicom")) {
        toast({ title: "Invalid file", description: `"${f.name}" is not supported for this field.`, variant: "destructive" });
        return false;
      }
      return true;
    });
    if (validFiles.length === 0) return;

    setUploadingFileType(fileType);
    const existingFiles = (patient[fileType] || []) as string[];
    const newUrls: string[] = [];

    try {
      for (const file of validFiles) {
        const url = await uploadPatientFile(clinicId, patient.id, file, user.uid, fileType);
        if (url) newUrls.push(url);
      }
      if (newUrls.length > 0) {
        await updatePatient(clinicId, patient.id, { [fileType]: [...existingFiles, ...newUrls] });
        toast({ title: "Files uploaded", description: `${newUrls.length} file(s) added.` });
      }
    } catch (err: any) {
      toast({ title: "Upload Failed", description: err.message || "Failed to upload file.", variant: "destructive" });
    } finally {
      setUploadingFileType(null);
      if (e.target) e.target.value = "";
    }
  };

  const handleNativeFilePicker = async (fileType: "photos" | "xrays" | "scans") => {
    if (!user || !clinicId || !patient) return;
    try {
      const images = await CapacitorCamera.pickImages({ quality: 90, limit: 5 });
      const fetchedFiles: File[] = [];
      for (let i = 0; i < images.photos.length; i++) {
        const photo = images.photos[i];
        let blob: Blob;
        try {
          if (photo.path) {
            const result = await Filesystem.readFile({ path: photo.path });
            const fmt = photo.format || "jpeg";
            const mimeType = fmt === "png" ? "image/png" : "image/jpeg";
            const fetchRes = await fetch(`data:${mimeType};base64,${result.data}`);
            blob = await fetchRes.blob();
          } else if (photo.webPath) {
            const response = await fetch(photo.webPath);
            blob = await response.blob();
          } else continue;
        } catch {
          continue;
        }

        try {
          const file = new File([blob], `${fileType}_${Date.now()}_${i}.${photo.format || "jpg"}`, {
            type: blob.type || "image/jpeg",
          });
          fetchedFiles.push(file);
        } catch {
          (blob as any).name = `${fileType}_${Date.now()}_${i}.${photo.format || "jpg"}`;
          fetchedFiles.push(blob as any);
        }
      }

      if (fetchedFiles.length === 0) return;

      setUploadingFileType(fileType);
      const existingFiles = (patient[fileType] || []) as string[];
      const newUrls: string[] = [];

      try {
        for (const file of fetchedFiles) {
          const url = await uploadPatientFile(clinicId, patient.id, file, user.uid, fileType);
          if (url) newUrls.push(url);
        }
        if (newUrls.length > 0) {
          await updatePatient(clinicId, patient.id, { [fileType]: [...existingFiles, ...newUrls] });
          toast({ title: "Files uploaded", description: `${newUrls.length} file(s) added.` });
        }
      } catch (err: any) {
        toast({ title: "Upload Failed", description: err.message || "Failed to upload file.", variant: "destructive" });
      } finally {
        setUploadingFileType(null);
      }
    } catch (err: any) {
      if (err.message && err.message.includes("User cancelled")) return;
      toast({ title: "Camera Error", description: err.message, variant: "destructive" });
    }
  };

  const handleDeleteExistingFile = async () => {
    if (!user || !clinicId || !previewFile || !patient) return;
    const { url, type, index } = previewFile;
    const existingFiles = (patient[type] as string[]) || [];
    const updatedFiles = existingFiles.filter((_, i) => i !== index);

    await deletePatientPhoto(url);
    const success = await updatePatient(clinicId, patient.id, { [type]: updatedFiles });
    if (success) {
      toast({ title: "Photo Deleted", description: "The photo has been removed." });
      setPreviewFile(null);
    } else {
      toast({ title: "Delete Failed", variant: "destructive" });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-16">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="ml-4 text-muted-foreground">Loading patient record...</p>
      </div>
    );
  }

  if (noClinic) {
    return <ClinicSetupAlert sectionName="Patients" />;
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild className="gap-1.5">
          <Link href="/patients">
            <ArrowLeft className="h-4 w-4" />
            Back to Patients
          </Link>
        </Button>
        <Alert variant="destructive">
          <ServerCrash className="h-5 w-5" />
          <AlertTitle>Database Error</AlertTitle>
          <ShadAlertDescription>{error}</ShadAlertDescription>
        </Alert>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center text-center p-8 min-h-[200px] border rounded-xl bg-muted/30">
        <Users className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-lg font-medium text-muted-foreground mb-2">Please log in.</p>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild className="gap-1.5">
          <Link href="/patients">
            <ArrowLeft className="h-4 w-4" />
            Back to Patients
          </Link>
        </Button>
        <Card className="p-10 text-center">
          <Users className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
          <h2 className="text-lg font-semibold">Patient Not Found</h2>
          <p className="text-sm text-muted-foreground mt-1 mb-4">
            This patient record could not be found or may have been deleted.
          </p>
          <Button asChild size="sm">
            <Link href="/patients">Return to Patient List</Link>
          </Button>
        </Card>
      </div>
    );
  }

  const patientTransactions = transactions
    .filter((t) => t.patientId === patient.id && t.type === "Earning")
    .sort((a, b) => {
      const dateA = new Date(a.paymentDate || a.date || 0).getTime();
      const dateB = new Date(b.paymentDate || b.date || 0).getTime();
      return dateB - dateA;
    });
  const patientPrescriptions = prescriptions.filter((p) => p.patientId === patient.id);

  const baseBillable =
    patient.linkedProcedures?.reduce((acc, proc) => acc + proc.cost * (proc.quantity || 1), 0) || 0;
  let discount = 0;
  if (patient.discountType === "percentage" && patient.discountValue) {
    discount = (baseBillable * patient.discountValue) / 100;
  } else if (patient.discountType === "fixed" && patient.discountValue) {
    discount = patient.discountValue;
  }
  const totalBillable = Math.max(0, baseBillable - discount);
  const totalPaid = patientTransactions.reduce((acc, t) => acc + t.amount, 0);
  const balanceDue = totalBillable - totalPaid;
  const financials = { baseBillable, discountAmount: discount, totalBillable, totalPaid, balanceDue };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-5">
      {/* Top Navigation Bar */}
      <div className="flex items-center justify-between gap-3 no-print">
        <Button variant="ghost" size="sm" asChild className="gap-1.5 -ml-2 text-muted-foreground hover:text-foreground">
          <Link href="/patients">
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Patients</span>
          </Link>
        </Button>
      </div>

      {/* Hero Patient Card: Left Identity Logo + Exact Right Information with Collapsible/Expandable Toggle */}
      <div className="rounded-2xl bg-card border border-border/80 shadow-sm overflow-hidden no-print">
        <div className="flex flex-col md:flex-row">
          {/* Left Side: Name Logo & Identity */}
          <div className="md:w-72 lg:w-80 shrink-0 bg-muted/25 dark:bg-muted/15 md:border-r border-b md:border-b-0 border-border/70 p-3.5 sm:p-5 md:p-6 flex flex-row md:flex-col items-start justify-between gap-3.5 md:gap-4">
            <div className="flex flex-row md:flex-col items-center md:items-start gap-3 sm:gap-3.5 min-w-0 flex-1 w-full">
              <Avatar className="h-14 w-14 sm:h-16 sm:w-16 md:h-24 md:w-24 shrink-0 ring-2 md:ring-4 ring-primary/15 shadow-sm">
                <AvatarImage src={undefined} />
                <AvatarFallback className="text-lg sm:text-xl md:text-3xl font-bold bg-primary/10 text-primary">
                  {patient.firstName?.[0]}
                  {patient.lastName?.[0]}
                </AvatarFallback>
              </Avatar>

              <div className="space-y-1 md:space-y-1.5 min-w-0 flex-1 text-left">
                <div className="flex items-start justify-between gap-2 md:block">
                  <h1 className="text-base sm:text-xl md:text-2xl font-bold text-foreground tracking-tight break-words leading-tight">
                    {patient.firstName} {patient.lastName}
                  </h1>
                  {/* Compact action buttons on mobile (top-right of identity) */}
                  <div className="flex md:hidden items-center gap-1.5 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[11px] font-medium"
                      onClick={() => setIsEditFormOpen(true)}
                    >
                      <Pencil className="mr-1 h-3 w-3" /> Edit
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" size="sm" className="h-7 w-7 p-0" title="Delete Patient">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This will permanently delete {patient.firstName} {patient.lastName}&apos;s record.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={handleDeletePatient}>Delete</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-start gap-1.5">
                  {patient.isConsult ? (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10 text-[11px] sm:text-xs"
                    >
                      Consult @ {patient.consultLocation || "N/A"}
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[11px] sm:text-xs">
                      Primary Patient
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-muted-foreground">
                  Patient File &bull; ID: <span className="font-mono">{patient.id.slice(0, 8)}</span>
                </p>
              </div>
            </div>

            {/* Action buttons on desktop */}
            <div className="hidden md:flex items-center gap-2 w-full justify-start pt-2 border-t border-border/50">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs font-medium"
                onClick={() => setIsEditFormOpen(true)}
              >
                <Pencil className="mr-1.5 h-3 w-3" /> Edit Record
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="sm" className="h-7 w-7 p-0" title="Delete Patient">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete {patient.firstName} {patient.lastName}&apos;s record.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDeletePatient}>Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>

          {/* Exact Right Side: All Patient Information with Collapsible & Expandable Menu */}
          <div className="flex-1 min-w-0 p-3.5 sm:p-5 md:p-6 flex flex-col justify-center">
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-border/60">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold text-foreground tracking-wide uppercase">
                  Patient Information
                </h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-primary hover:text-primary/80 gap-1 px-2 font-medium shrink-0"
                onClick={() => setShowAllDetails((prev) => !prev)}
              >
                <span>{showAllDetails ? "Collapse" : "See all"}</span>
                {showAllDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </Button>
            </div>

            {showAllDetails ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 text-xs sm:text-sm">
                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <CalendarIcon className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">DOB & Age</p>
                    <p className="text-foreground font-medium truncate">
                      {patient.dateOfBirth
                        ? `${format(new Date(patient.dateOfBirth), "dd/MM/yyyy")} (${differenceInYears(
                            new Date(),
                            new Date(patient.dateOfBirth)
                          )} yrs)`
                        : "N/A"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <Phone className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Phone</p>
                    <p className="text-foreground font-medium truncate">{patient.contactNumber || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <MessageSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">WhatsApp</p>
                    <p className="text-foreground font-medium truncate">{patient.whatsappId || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <Mail className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Email</p>
                    <p className="text-foreground font-medium truncate">{patient.email || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <User className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Gender</p>
                    <p className="text-foreground font-medium truncate">{patient.gender || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <Droplets className="h-4 w-4 text-rose-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Blood Group</p>
                    <p className="text-foreground font-medium truncate">{patient.bloodGroup || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40">
                  <Briefcase className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Occupation</p>
                    <p className="text-foreground font-medium truncate">{patient.occupation || "N/A"}</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 text-muted-foreground bg-muted/40 dark:bg-muted/20 px-3 py-2 rounded-lg border border-border/40 sm:col-span-2">
                  <MapPin className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80 font-medium">Address</p>
                    <p className="text-foreground font-medium break-words">{patient.address || "N/A"}</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4 flex-wrap text-xs sm:text-sm text-muted-foreground py-1">
                {patient.contactNumber && (
                  <span className="inline-flex items-center gap-1.5 bg-muted/40 px-2.5 py-1.5 rounded-md">
                    <Phone className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="text-foreground font-medium">{patient.contactNumber}</span>
                  </span>
                )}
                {patient.dateOfBirth && (
                  <span className="inline-flex items-center gap-1.5 bg-muted/40 px-2.5 py-1.5 rounded-md">
                    <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="text-foreground font-medium">
                      {differenceInYears(new Date(), new Date(patient.dateOfBirth))} yrs
                    </span>
                  </span>
                )}
                {patient.gender && patient.gender !== "Other" && (
                  <span className="inline-flex items-center gap-1.5 bg-muted/40 px-2.5 py-1.5 rounded-md">
                    <User className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="text-foreground font-medium">{patient.gender}</span>
                  </span>
                )}
                {patient.email && (
                  <span className="inline-flex items-center gap-1.5 bg-muted/40 px-2.5 py-1.5 rounded-md">
                    <Mail className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="text-foreground font-medium truncate">{patient.email}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clinical & Financial Tabs */}
      <Tabs value={activeDetailTab} onValueChange={setActiveDetailTab}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 no-print mb-4">
          <div className="w-full sm:w-auto overflow-x-auto whitespace-nowrap pb-1 sm:pb-0">
            <TabsList className="inline-flex w-max sm:w-auto">
              <TabsTrigger value="procedures">
                <ClipboardList className="mr-1.5 h-4 w-4" />
                Procedures
              </TabsTrigger>
              <TabsTrigger value="dental-chart">Dental Chart</TabsTrigger>
              <TabsTrigger value="history">
                <BriefcaseMedical className="mr-1.5 h-4 w-4" />
                History
              </TabsTrigger>
              <TabsTrigger value="attachments">
                <Upload className="mr-1.5 h-4 w-4" />
                Attachments
              </TabsTrigger>
              <TabsTrigger value="billing">
                <Wallet className="mr-1.5 h-4 w-4" />
                Billing
              </TabsTrigger>
              <TabsTrigger value="prescriptions">
                <FileText className="mr-1.5 h-4 w-4" />
                Prescriptions
              </TabsTrigger>
            </TabsList>
          </div>
          <div className="flex justify-end sm:block">
            <Button variant="outline" onClick={handlePrint} className="no-print">
              <Printer className="mr-2 h-4 w-4" />
              Print
            </Button>
          </div>
        </div>

        {/* Procedures Tab */}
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
                      {patient.linkedProcedures.length} procedure{patient.linkedProcedures.length === 1 ? "" : "s"}
                    </Badge>
                  )}
                  <Button
                    size="sm"
                    className="gap-1.5 text-xs font-medium h-8"
                    onClick={() => {
                      setProceduresToLink([]);
                      setToothNumberToLink("");
                      setQuantityToLink(1);
                      setIsLinkDialogOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Link Procedure
                  </Button>
                </div>
              </div>

              {!patient.linkedProcedures || patient.linkedProcedures.length === 0 ? (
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
                      setProceduresToLink([]);
                      setToothNumberToLink("");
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
                    const stepsCompleted = subSteps.filter((s) => s.completed).length;
                    const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                    const procStartDate = proc.date ? formatSafeDate(proc.date) : "";

                    return (
                      <div key={pIndex} className="border rounded-xl bg-card/80 p-4 sm:p-5 shadow-sm space-y-3.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-base text-foreground">{proc.procedureName}</span>
                              {proc.toothNumber && (
                                <Badge variant="outline" className="text-3xs px-1.5 py-0 h-4 border-primary/30 text-primary">
                                  Tooth #{proc.toothNumber}
                                </Badge>
                              )}
                              {procStartDate && (
                                <span className="text-xs font-medium text-muted-foreground">&bull; Date: {procStartDate}</span>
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
                              onClick={() => handleUnlinkProcedure(pIndex)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500"
                            )}
                            style={{ width: `${stepsPct}%` }}
                          />
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                            <span>Sub-procedures & Milestones</span>
                            <span className="font-normal lowercase text-3xs text-muted-foreground/75">
                              click checkbox to toggle status
                            </span>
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
                                        onCheckedChange={() => handleTogglePatientSubProcedure(pIndex, sIndex)}
                                        className="h-3.5 w-3.5 shrink-0"
                                      />
                                      <span
                                        className={cn(
                                          "truncate font-medium text-xs leading-tight",
                                          step.completed ? "text-foreground" : "text-muted-foreground"
                                        )}
                                      >
                                        {step.name}
                                      </span>
                                      {step.isCustom && (
                                        <Badge
                                          variant="outline"
                                          className="text-[10px] px-1 py-0 h-4 bg-primary/10 text-primary border-primary/20 shrink-0"
                                        >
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
                                      <span className="text-3xs text-muted-foreground/60 italic px-1">Pending</span>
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
                                          onClick={() =>
                                            setSubStepToDelete({
                                              procedureIndex: pIndex,
                                              stepIndex: sIndex,
                                              stepName: step.name,
                                              procedureName: proc.procedureName,
                                            })
                                          }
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

        {/* Dental Chart Tab */}
        <TabsContent value="dental-chart" className="mt-4">
          <DentalChart
            markedTeeth={patient.markedTeeth || []}
            onTeethChange={handleTeethChange}
            stagedObservations={patient.stagedObservations || []}
            onObservationsChange={handleObservationsChange}
          />
        </TabsContent>

        {/* History Tab */}
        <TabsContent value="history" className="mt-4">
          <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
            <CardContent className="p-0 sm:p-6 space-y-6">
              <div className="space-y-4">
                <div>
                  <h4 className="font-semibold">Medical History</h4>
                  <p className="text-muted-foreground">{patient.medicalHistory || "No medical history recorded."}</p>
                </div>
                <div>
                  <h4 className="font-semibold">Allergies</h4>
                  <p className="text-muted-foreground">{patient.allergies || "No allergies recorded."}</p>
                </div>
                <Separator />
                <div>
                  <h4 className="font-semibold">Dental History</h4>
                  <p className="text-muted-foreground">{patient.dentalHistory || "No dental history recorded."}</p>
                </div>
              </div>

              <Separator />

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
                      {patient.linkedProcedures.length} procedure{patient.linkedProcedures.length === 1 ? "" : "s"} linked
                    </Badge>
                  )}
                </div>

                {!patient.linkedProcedures || patient.linkedProcedures.length === 0 ? (
                  <div className="text-center py-8 border border-dashed rounded-lg bg-muted/20">
                    <Activity className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                    <p className="text-sm font-medium text-foreground">No procedures recorded yet</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Link a procedure in the Billing tab or schedule an appointment to track sub-procedures.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {patient.linkedProcedures.map((proc, pIndex) => {
                      const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                      const stepsTotal = subSteps.length;
                      const stepsCompleted = subSteps.filter((s) => s.completed).length;
                      const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                      const procStartDate = proc.date ? formatSafeDate(proc.date) : "";

                      return (
                        <div key={pIndex} className="border rounded-lg bg-card/70 p-4 shadow-sm space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-sm sm:text-base text-foreground">{proc.procedureName}</span>
                                {proc.toothNumber && (
                                  <Badge variant="outline" className="text-3xs px-1.5 py-0 h-4 border-primary/30 text-primary">
                                    Tooth #{proc.toothNumber}
                                  </Badge>
                                )}
                                {procStartDate && (
                                  <span className="text-xs text-muted-foreground">&bull; Initiated {procStartDate}</span>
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

                          <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-300",
                                stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500"
                              )}
                              style={{ width: `${stepsPct}%` }}
                            />
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                              <span>Sub-procedures & Milestones</span>
                              <span className="font-normal lowercase text-3xs text-muted-foreground/75">
                                click checkbox to toggle status
                              </span>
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
                                          onCheckedChange={() => handleTogglePatientSubProcedure(pIndex, sIndex)}
                                          className="h-3.5 w-3.5 shrink-0"
                                        />
                                        <span
                                          className={cn(
                                            "truncate font-medium text-xs leading-tight",
                                            step.completed ? "text-foreground" : "text-muted-foreground"
                                          )}
                                        >
                                          {step.name}
                                        </span>
                                        {step.isCustom && (
                                          <Badge
                                            variant="outline"
                                            className="text-[10px] px-1 py-0 h-4 bg-primary/10 text-primary border-primary/20 shrink-0"
                                          >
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
                                        <span className="text-3xs text-muted-foreground/60 italic px-1">Pending</span>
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
                                            onClick={() =>
                                              setSubStepToDelete({
                                                procedureIndex: pIndex,
                                                stepIndex: sIndex,
                                                stepName: step.name,
                                                procedureName: proc.procedureName,
                                              })
                                            }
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

        {/* Attachments Tab */}
        <TabsContent value="attachments" className="mt-4">
          <Card className="border-none shadow-none bg-transparent">
            <CardContent className="p-0 space-y-6">
              {[
                { type: "photos", label: "Patient Photos" },
                { type: "xrays", label: "X-Rays / Radiographs" },
                { type: "scans", label: "Intraoral Scans" },
              ].map(({ type, label }) => {
                const fileType = type as "photos" | "xrays" | "scans";
                const existingFiles = (patient[fileType] as string[]) || [];
                const isUploadingThis = uploadingFileType === fileType;

                return (
                  <div key={fileType}>
                    <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">{label}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {existingFiles.map((url, i) => (
                        <div
                          key={i}
                          className="relative w-14 h-14 rounded-lg overflow-hidden border-2 border-border hover:border-primary transition-colors bg-muted"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewFile({ url, type: fileType, index: i })}
                            className="block w-full h-full focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
                          >
                            <img src={url} alt={`${label} ${i + 1}`} className="w-full h-full object-cover" />
                          </button>
                        </div>
                      ))}
                      <div className="relative">
                        <input
                          id={`card-upload-${fileType}-${patient.id}`}
                          type="file"
                          accept={fileType === "scans" ? ".ply,.obj,.stl" : "image/*,.dicom"}
                          multiple
                          className="hidden"
                          onChange={(e) => handleCardFileSelect(e, fileType)}
                        />
                        <label
                          htmlFor={`card-upload-${fileType}-${patient.id}`}
                          onClick={(e) => {
                            if (Capacitor.isNativePlatform() && fileType !== "scans") {
                              e.preventDefault();
                              handleNativeFilePicker(fileType);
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

        {/* Billing Tab */}
        <TabsContent value="billing" className="mt-4">
          <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
            <CardHeader className="px-0 sm:px-6">
              <CardTitle>Billing Summary</CardTitle>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap justify-around pt-2 text-center gap-3">
                {financials.discountAmount > 0 && (
                  <div>
                    <p className="text-lg sm:text-2xl font-bold text-muted-foreground line-through">
                      ₹{financials.baseBillable.toLocaleString()}
                    </p>
                    <p className="text-xs sm:text-sm text-muted-foreground">Base Billable</p>
                  </div>
                )}
                {financials.discountAmount > 0 && (
                  <div>
                    <p className="text-lg sm:text-2xl font-bold text-red-600">
                      -₹{financials.discountAmount.toLocaleString()}
                    </p>
                    <p className="text-xs sm:text-sm text-muted-foreground">
                      Discount ({patient.discountType === "percentage" ? `${patient.discountValue}%` : "Fixed"})
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-lg sm:text-2xl font-bold">₹{financials.totalBillable.toLocaleString()}</p>
                  <p className="text-xs sm:text-sm text-muted-foreground">Billable</p>
                </div>
                <div>
                  <p className="text-lg sm:text-2xl font-bold text-green-600">₹{financials.totalPaid.toLocaleString()}</p>
                  <p className="text-xs sm:text-sm text-muted-foreground">Paid</p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-lg sm:text-2xl font-bold text-red-600">₹{financials.balanceDue.toLocaleString()}</p>
                  <p className="text-xs sm:text-sm text-muted-foreground">Balance Due</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-0 sm:px-6">
              <div className="flex flex-wrap justify-end gap-2 mb-3">
                <Button variant="outline" size="sm" className="text-xs h-8" onClick={handleOpenDiscountDialog}>
                  <Percent className="mr-1 h-3.5 w-3.5" />
                  Discount
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-8"
                  onClick={() => {
                    setProceduresToLink([]);
                    setToothNumberToLink("");
                    setQuantityToLink(1);
                    setIsLinkDialogOpen(true);
                  }}
                >
                  <Link2 className="mr-1 h-3.5 w-3.5" />
                  Link Procedure
                </Button>
              </div>

              {/* Mobile-friendly procedure list */}
              <div className="space-y-2 sm:hidden">
                {(patient.linkedProcedures || []).map((proc, index) => {
                  const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                  const stepsTotal = subSteps.length;
                  const stepsCompleted = subSteps.filter((s) => s.completed).length;
                  const stepsPct = stepsTotal > 0 ? Math.round((stepsCompleted / stepsTotal) * 100) : 0;
                  const isExpanded = expandedBillingProcs[`${patient.id}-${index}`];

                  return (
                    <div key={index} className="py-2 border-b last:border-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{proc.procedureName}</p>
                          <p className="text-xs text-muted-foreground">
                            {proc.toothNumber ? `Tooth: ${proc.toothNumber} · ` : ""}Qty: {proc.quantity || 1}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-semibold">
                            ₹{(proc.cost * (proc.quantity || 1)).toLocaleString()}
                          </span>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleUnlinkProcedure(index)}>
                            <X className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>
                      {stepsTotal > 0 && (
                        <div>
                          <button
                            type="button"
                            className="text-2xs text-primary flex items-center gap-1"
                            onClick={() =>
                              setExpandedBillingProcs((prev) => ({
                                ...prev,
                                [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`],
                              }))
                            }
                          >
                            {stepsCompleted}/{stepsTotal} steps ({stepsPct}%)
                            {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          </button>
                          {isExpanded && (
                            <div className="mt-1.5 space-y-1">
                              {subSteps.map((s, sIdx) => {
                                const sDate = s.completedAt || (s.completed ? proc.date : undefined);
                                return (
                                  <div
                                    key={sIdx}
                                    className={cn(
                                      "flex items-center justify-between gap-2 px-2 py-1 rounded border text-xs",
                                      s.completed
                                        ? "bg-emerald-500/10 border-emerald-500/30"
                                        : "bg-muted/30 border-border/40 text-muted-foreground"
                                    )}
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <Checkbox
                                        checked={s.completed}
                                        onCheckedChange={() => handleTogglePatientSubProcedure(index, sIdx)}
                                        className="h-3 w-3 shrink-0"
                                      />
                                      <span
                                        className={cn(
                                          "truncate text-2xs font-medium",
                                          s.completed ? "text-foreground" : "text-muted-foreground"
                                        )}
                                      >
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
                {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) && (
                  <p className="text-center text-muted-foreground py-4 text-sm">No procedures billed yet.</p>
                )}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Procedure</TableHead>
                      <TableHead>Progress</TableHead>
                      <TableHead>Qty</TableHead>
                      <TableHead className="text-right">Total Cost</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(patient.linkedProcedures || []).map((proc, index) => {
                      const subSteps = reconcileSubProcedures(proc.subProcedures, proc.procedureName);
                      const stepsTotal = subSteps.length;
                      const stepsCompleted = subSteps.filter((s) => s.completed).length;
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
                                    onClick={() =>
                                      setExpandedBillingProcs((prev) => ({
                                        ...prev,
                                        [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`],
                                      }))
                                    }
                                    className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                                    title="Toggle sub-procedure steps"
                                  >
                                    {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                                <span>
                                  {proc.procedureName} {proc.toothNumber && `(${proc.toothNumber})`}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="max-w-[180px]">
                              {stepsTotal > 0 ? (
                                <div
                                  className="cursor-pointer"
                                  onClick={() =>
                                    setExpandedBillingProcs((prev) => ({
                                      ...prev,
                                      [`${patient.id}-${index}`]: !prev[`${patient.id}-${index}`],
                                    }))
                                  }
                                  title="Click to toggle sub-procedure dates"
                                >
                                  <div className="flex justify-between text-3xs text-muted-foreground font-medium">
                                    <span>
                                      {stepsCompleted}/{stepsTotal} steps
                                    </span>
                                    <span>{stepsPct}%</span>
                                  </div>
                                  <div className="w-full bg-muted rounded-full h-1.5 mt-0.5 overflow-hidden">
                                    <div
                                      className={cn(
                                        "h-full rounded-full transition-all",
                                        stepsPct === 100 ? "bg-emerald-500" : stepsPct >= 50 ? "bg-blue-500" : "bg-amber-500"
                                      )}
                                      style={{ width: `${stepsPct}%` }}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell>{proc.quantity || 1}</TableCell>
                            <TableCell className="text-right">
                              ₹{(proc.cost * (proc.quantity || 1)).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="ghost" size="icon" onClick={() => handleUnlinkProcedure(index)}>
                                <X className="h-4 w-4 text-destructive" />
                              </Button>
                            </TableCell>
                          </TableRow>
                          {isExpanded && stepsTotal > 0 && (
                            <TableRow key={`${index}-expanded`} className="bg-muted/15 border-b">
                              <TableCell colSpan={5} className="py-2.5 px-6">
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between text-2xs font-semibold uppercase text-muted-foreground">
                                    <span>Sub-procedures & Recorded Dates</span>
                                    <span className="normal-case">
                                      {stepsCompleted}/{stepsTotal} completed
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
                                    {subSteps.map((s, sIdx) => {
                                      const sDate = s.completedAt || (s.completed ? proc.date : undefined);
                                      return (
                                        <div
                                          key={sIdx}
                                          className={cn(
                                            "flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-xs",
                                            s.completed
                                              ? "bg-emerald-500/10 border-emerald-500/30"
                                              : "bg-background/80 border-border/40 text-muted-foreground"
                                          )}
                                        >
                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <Checkbox
                                              checked={s.completed}
                                              onCheckedChange={() => handleTogglePatientSubProcedure(index, sIdx)}
                                              className="h-3.5 w-3.5 shrink-0"
                                            />
                                            <span
                                              className={cn(
                                                "truncate font-medium text-2xs",
                                                s.completed ? "text-foreground" : "text-muted-foreground"
                                              )}
                                            >
                                              {s.name}
                                            </span>
                                          </div>
                                          <div className="shrink-0 flex items-center gap-1">
                                            {s.completed ? (
                                              <span
                                                title={formatSafeDateTime(sDate)}
                                                className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded font-medium border border-emerald-300 dark:border-emerald-800"
                                              >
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
                                                  onClick={() =>
                                                    setSubStepToDelete({
                                                      procedureIndex: index,
                                                      stepIndex: sIdx,
                                                      stepName: s.name,
                                                      procedureName: proc.procedureName,
                                                    })
                                                  }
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
                {(!patient.linkedProcedures || patient.linkedProcedures.length === 0) && (
                  <p className="text-center text-muted-foreground pt-4">No procedures billed yet.</p>
                )}
              </div>

              {/* Payment Transactions */}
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
                    onClick={() => handleOpenRecordPayment(financials.balanceDue > 0 ? financials.balanceDue : undefined)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Record Payment
                  </Button>
                </div>

                {patientTransactions.length > 0 ? (
                  <>
                    <div className="space-y-2 sm:hidden">
                      {patientTransactions.map((trans) => (
                        <div key={trans.id} className="p-2.5 rounded-lg border bg-card/60 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-sm text-green-600">₹{trans.amount.toLocaleString()}</span>
                            <Badge variant="outline" className="text-3xs">
                              {trans.paymentMethod || "Other"}
                            </Badge>
                          </div>
                          <div className="flex items-center justify-between text-muted-foreground text-3xs">
                            <span>{trans.paymentDate ? format(new Date(trans.paymentDate), "dd/MM/yyyy") : "N/A"}</span>
                            <span className="truncate max-w-[150px]">{trans.description || trans.category}</span>
                          </div>
                          <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-border/40">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => handleOpenEditTransaction(trans)}
                            >
                              <Pencil className="h-3 w-3 mr-1" /> Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-destructive hover:text-destructive/90"
                              onClick={() => setTransactionToDelete(trans)}
                            >
                              <Trash2 className="h-3 w-3 mr-1" /> Delete
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>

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
                          {patientTransactions.map((trans) => (
                            <TableRow key={trans.id} className="text-xs">
                              <TableCell className="font-medium">
                                {trans.paymentDate ? format(new Date(trans.paymentDate), "dd/MM/yyyy") : "N/A"}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-3xs">
                                  {trans.paymentMethod || "Other"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {trans.description ? (
                                  <span>
                                    {trans.description}{" "}
                                    <span className="text-3xs text-muted-foreground/70">({trans.category})</span>
                                  </span>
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
                                    onClick={() => handleOpenEditTransaction(trans)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive hover:text-destructive/90"
                                    title="Delete Payment"
                                    onClick={() => setTransactionToDelete(trans)}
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

        {/* Prescriptions Tab */}
        <TabsContent value="prescriptions" className="mt-4">
          <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
            <CardHeader className="px-0 sm:px-6">
              <CardTitle>Prescription History</CardTitle>
            </CardHeader>
            <CardContent className="px-0 sm:px-6">
              {patientPrescriptions.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Medications</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {patientPrescriptions.map((presc) => (
                      <TableRow key={presc.id}>
                        <TableCell>{format(new Date(presc.date), "dd/MM/yyyy")}</TableCell>
                        <TableCell>{presc.items.map((i) => i.drugName).join(", ")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-center text-muted-foreground">No prescriptions found.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Patient Form Dialog */}
      <PatientFormDialog open={isEditFormOpen} onOpenChange={setIsEditFormOpen} patientToEdit={patient} />

      {/* Link Procedures Dialog */}
      <Dialog
        open={isLinkDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setProceduresToLink([]);
            setToothNumberToLink("");
            setQuantityToLink(1);
          }
          setIsLinkDialogOpen(open);
        }}
      >
        <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-3.5 sm:p-6 no-print">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">Link Procedures to {patient.firstName}</DialogTitle>
          </DialogHeader>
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
                        <CommandItem
                          key={p.id}
                          value={`${p.name.toLowerCase()} ${String(p.cost).toLowerCase()}`}
                          onSelect={() => {
                            if (isSelected) {
                              setProceduresToLink((prev) => prev.filter((id) => id !== p.id));
                            } else {
                              setProceduresToLink((prev) => [...prev, p.id]);
                            }
                          }}
                        >
                          <div
                            className={cn(
                              "mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary",
                              isSelected ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible"
                            )}
                          >
                            <Check className="h-4 w-4" />
                          </div>
                          <div className="flex-1">{p.name}</div>
                          <div className="text-muted-foreground">₹{p.cost}</div>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
            <div className="space-y-2">
              <Label htmlFor="toothNumberToLink">Tooth Number / Notes (Optional)</Label>
              <Input
                id="toothNumberToLink"
                value={toothNumberToLink}
                onChange={(e) => setToothNumberToLink(e.target.value)}
                placeholder="e.g., 14, 25 or notes"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quantityToLink">Quantity</Label>
              <Input
                id="quantityToLink"
                type="number"
                value={quantityToLink}
                onChange={(e) => setQuantityToLink(parseInt(e.target.value) || 1)}
                min="1"
              />
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button onClick={handleLinkProcedure} disabled={proceduresToLink.length === 0}>
              Link Procedure(s)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discount Dialog */}
      <Dialog open={isDiscountDialogOpen} onOpenChange={setIsDiscountDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Apply Discount</DialogTitle>
            <DialogDescription>
              Apply an overall discount to {patient.firstName} {patient.lastName}&apos;s total billable amount.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Discount Type</Label>
              <Select value={discountType} onValueChange={(val: "fixed" | "percentage") => setDiscountType(val)}>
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
              <Label>{discountType === "fixed" ? "Discount Amount (₹)" : "Discount Percentage (%)"}</Label>
              <Input
                type="number"
                value={discountValueState}
                onChange={(e) => setDiscountValueState(e.target.value)}
                min="0"
                max={discountType === "percentage" ? "100" : undefined}
                placeholder={discountType === "fixed" ? "e.g. 500" : "e.g. 10"}
              />
            </div>
            <div className="bg-muted p-3 rounded-lg text-xs space-y-1 border">
              <div className="flex justify-between">
                <span>Base Billable:</span>
                <span className="font-semibold">₹{baseBillable.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Applied Discount:</span>
                <span className="font-semibold text-red-600">
                  - ₹
                  {(() => {
                    const val = parseFloat(discountValueState) || 0;
                    if (discountType === "percentage") {
                      return ((baseBillable * val) / 100).toLocaleString();
                    }
                    return val.toLocaleString();
                  })()}
                </span>
              </div>
              <div className="flex justify-between border-t border-muted-foreground/20 pt-1 font-semibold text-sm">
                <span>New Total Billable:</span>
                <span>
                  ₹
                  {(() => {
                    const val = parseFloat(discountValueState) || 0;
                    const disc = discountType === "percentage" ? (baseBillable * val) / 100 : val;
                    return Math.max(0, baseBillable - disc).toLocaleString();
                  })()}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDiscountDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleApplyDiscount}>Apply Discount</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Dialog */}
      <Dialog open={!!previewFile} onOpenChange={(open) => !open && setPreviewFile(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden bg-black/90 border-none no-print">
          <DialogTitle className="sr-only">Photo Preview</DialogTitle>
          <div className="relative w-full h-[80vh] flex items-center justify-center">
            {previewFile && <img src={previewFile.url} alt="Preview" className="max-w-full max-h-full object-contain" />}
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

      {/* Delete Sub-procedure AlertDialog */}
      <AlertDialog
        open={!!subStepToDelete}
        onOpenChange={(open) => {
          if (!open) setSubStepToDelete(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base sm:text-lg">Delete subprocedure for this patient?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-semibold text-foreground">&quot;{subStepToDelete?.stepName}&quot;</span> from{" "}
              {patient.firstName} {patient.lastName}&apos;s {subStepToDelete?.procedureName} record? This step will be removed specifically for this patient.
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
      <Dialog
        open={isEditTransactionOpen}
        onOpenChange={(open) => {
          if (!open) {
            setIsEditTransactionOpen(false);
            setTransactionToEdit(null);
          }
        }}
      >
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
              <Label htmlFor="edit-trans-amount" className="text-xs font-medium">
                Amount (₹) *
              </Label>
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
              <Label htmlFor="edit-trans-date" className="text-xs font-medium">
                Payment Date *
              </Label>
              <DatePicker
                id="edit-trans-date"
                value={editPaymentDate}
                onChange={setEditPaymentDate}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-method" className="text-xs font-medium">
                Payment Method
              </Label>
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
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-category" className="text-xs font-medium">
                Category
              </Label>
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
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-trans-desc" className="text-xs font-medium">
                Description / Notes (Optional)
              </Label>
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
              onClick={() => {
                setIsEditTransactionOpen(false);
                setTransactionToEdit(null);
              }}
            >
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={isSubmittingTransaction} onClick={handleSaveEditTransaction}>
              {isSubmittingTransaction && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog
        open={isRecordPaymentOpen}
        onOpenChange={(open) => {
          if (!open) setIsRecordPaymentOpen(false);
        }}
      >
        <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-primary" />
              Record Payment
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Record a payment transaction for {patient.firstName} {patient.lastName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 py-3 text-xs sm:text-sm">
            <div className="space-y-1">
              <Label htmlFor="record-trans-amount" className="text-xs font-medium">
                Amount (₹) *
              </Label>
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
              <Label htmlFor="record-trans-date" className="text-xs font-medium">
                Payment Date *
              </Label>
              <DatePicker
                id="record-trans-date"
                value={recordPaymentDate}
                onChange={setRecordPaymentDate}
                disabled={isSubmittingTransaction}
                className="h-9 text-xs sm:text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-method" className="text-xs font-medium">
                Payment Method
              </Label>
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
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-category" className="text-xs font-medium">
                Category
              </Label>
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
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="record-trans-desc" className="text-xs font-medium">
                Description / Notes (Optional)
              </Label>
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
              onClick={() => setIsRecordPaymentOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={isSubmittingTransaction} onClick={handleSaveRecordPayment}>
              {isSubmittingTransaction && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Payment Transaction AlertDialog */}
      <AlertDialog
        open={!!transactionToDelete}
        onOpenChange={(open) => {
          if (!open) setTransactionToDelete(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base sm:text-lg">Delete Payment Transaction?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground">
              Are you sure you want to delete this payment of{" "}
              <span className="font-semibold text-foreground">₹{transactionToDelete?.amount?.toLocaleString()}</span> recorded on{" "}
              {transactionToDelete?.paymentDate ? format(new Date(transactionToDelete.paymentDate), "dd/MM/yyyy") : "this date"}? This will
              update the patient&apos;s paid amount and balance due.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel disabled={isSubmittingTransaction} onClick={() => setTransactionToDelete(null)}>
              Cancel
            </AlertDialogCancel>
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
