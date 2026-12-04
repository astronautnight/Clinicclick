'use client';

import React, { useState, useEffect, useCallback, type ChangeEvent, type FormEvent } from "react";
import { addPatient, updatePatient, uploadPatientFile } from "@/services/patient-service";
import { useUser, useFirestore } from "@/firebase";
import { Capacitor } from "@capacitor/core";
import { Camera as CapacitorCamera } from "@capacitor/camera";
import { Filesystem } from "@capacitor/filesystem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DentalChart } from "@/components/dental-chart";
import { useToast } from "@/hooks/use-toast";
import { useFormDiscardGuard } from "@/components/ui/form-discard-warning";
import type { Patient } from "@/types";
import { format, subYears } from "date-fns";
import {
  BriefcaseMedical,
  FileText,
  ImagePlus,
  Loader2,
  Upload,
  User,
  X,
} from "lucide-react";

type PatientFormData = Omit<
  Patient,
  "id" | "createdAt" | "updatedAt" | "photos" | "videos" | "linkedProcedures" | "totalPaidOverride"
> & {
  photos?: File[];
  videos?: File[];
};

const initialPatientData: PatientFormData = {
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

interface PatientFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientToEdit?: Patient | null;
  onSuccess?: (patientId: string, isEdit: boolean) => void;
}

export function PatientFormDialog({
  open,
  onOpenChange,
  patientToEdit,
  onSuccess,
}: PatientFormDialogProps) {
  const { user, clinicId } = useUser();
  const db = useFirestore();
  const { toast } = useToast();

  const [formData, setFormData] = useState<PatientFormData>(initialPatientData);
  const [age, setAge] = useState<number | string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<{ photos: File[]; xrays: File[]; scans: File[] }>({
    photos: [],
    xrays: [],
    scans: [],
  });
  const [pendingUrls, setPendingUrls] = useState<{ photos: string[]; xrays: string[]; scans: string[] }>({
    photos: [],
    xrays: [],
    scans: [],
  });

  const editingPatientId = patientToEdit?.id || null;

  useEffect(() => {
    if (open) {
      if (patientToEdit) {
        setFormData({
          ...initialPatientData,
          ...patientToEdit,
          markedTeeth: patientToEdit.markedTeeth || [],
          stagedObservations: patientToEdit.stagedObservations || [],
          photos: [],
          videos: [],
        });
      } else {
        setFormData(initialPatientData);
      }
      setAge("");
      setPendingFiles({ photos: [], xrays: [], scans: [] });
      setPendingUrls({ photos: [], xrays: [], scans: [] });
    }
  }, [open, patientToEdit]);

  const isPatientFormDirty = useCallback(() => {
    if (!open) return false;
    if (patientToEdit) {
      return (
        formData.firstName !== (patientToEdit.firstName || "") ||
        formData.lastName !== (patientToEdit.lastName || "") ||
        formData.contactNumber !== (patientToEdit.contactNumber || "") ||
        formData.dateOfBirth !== (patientToEdit.dateOfBirth || "") ||
        formData.gender !== (patientToEdit.gender || "Other") ||
        (formData.email || "") !== (patientToEdit.email || "") ||
        (formData.whatsappId || "") !== (patientToEdit.whatsappId || "") ||
        (formData.address || "") !== (patientToEdit.address || "") ||
        (formData.occupation || "") !== (patientToEdit.occupation || "") ||
        (formData.bloodGroup || "") !== (patientToEdit.bloodGroup || "") ||
        (formData.medicalHistory || "") !== (patientToEdit.medicalHistory || "") ||
        (formData.dentalHistory || "") !== (patientToEdit.dentalHistory || "") ||
        (formData.diagnosis || "") !== (patientToEdit.diagnosis || "") ||
        (formData.treatmentPlan || "") !== (patientToEdit.treatmentPlan || "") ||
        pendingFiles.photos.length > 0 ||
        pendingFiles.xrays.length > 0 ||
        pendingFiles.scans.length > 0
      );
    }
    return (
      formData.firstName.trim() !== "" ||
      formData.lastName.trim() !== "" ||
      formData.contactNumber.trim() !== "" ||
      formData.dateOfBirth.trim() !== "" ||
      formData.gender !== "Other" ||
      (formData.email || "").trim() !== "" ||
      (formData.whatsappId || "").trim() !== "" ||
      (formData.address || "").trim() !== "" ||
      (formData.occupation || "").trim() !== "" ||
      (formData.bloodGroup || "").trim() !== "" ||
      (formData.medicalHistory || "").trim() !== "" ||
      (formData.dentalHistory || "").trim() !== "" ||
      (formData.diagnosis || "").trim() !== "" ||
      (formData.treatmentPlan || "").trim() !== "" ||
      formData.isConsult ||
      (formData.consultLocation || "").trim() !== "" ||
      pendingFiles.photos.length > 0 ||
      pendingFiles.xrays.length > 0 ||
      pendingFiles.scans.length > 0
    );
  }, [open, patientToEdit, formData, pendingFiles]);

  const { requestClose: requestClosePatientForm } = useFormDiscardGuard({
    enabled: open,
    isDirty: isPatientFormDirty,
    onDiscard: () => {
      onOpenChange(false);
      setFormData(initialPatientData);
      setAge("");
      setPendingFiles({ photos: [], xrays: [], scans: [] });
      setPendingUrls({ photos: [], xrays: [], scans: [] });
    },
  });

  const handleInputChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (value: "Male" | "Female" | "Other") => {
    setFormData((prev) => ({ ...prev, gender: value }));
  };

  const handleAgeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setAge(value);
  };

  const handleAgeBlur = () => {
    const numericAge = parseInt(String(age), 10);
    if (!isNaN(numericAge) && numericAge >= 0 && numericAge < 150) {
      const birthDate = subYears(new Date(), numericAge);
      setFormData((prev) => ({ ...prev, dateOfBirth: format(birthDate, "yyyy-MM-dd") }));
    }
  };

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>, fileType: "photos" | "xrays" | "scans") => {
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

    setPendingFiles((prev) => ({ ...prev, [fileType]: [...prev[fileType], ...validFiles] }));
    const newUrls = validFiles.map((f) => URL.createObjectURL(f));
    setPendingUrls((prev) => ({ ...prev, [fileType]: [...prev[fileType], ...newUrls] }));
    if (e.target) e.target.value = "";
  };

  const removePendingFile = (index: number, fileType: "photos" | "xrays" | "scans") => {
    URL.revokeObjectURL(pendingUrls[fileType][index]);
    setPendingFiles((prev) => ({ ...prev, [fileType]: prev[fileType].filter((_, i) => i !== index) }));
    setPendingUrls((prev) => ({ ...prev, [fileType]: prev[fileType].filter((_, i) => i !== index) }));
  };

  const removeExistingFile = (index: number, fileType: "photos" | "xrays" | "scans") => {
    setFormData((prev) => ({
      ...prev,
      [fileType]: ((prev[fileType] as unknown as string[]) || []).filter((_, i) => i !== index),
    }));
  };

  const handleNativeFilePicker = async (fileType: "photos" | "xrays" | "scans") => {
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

      setPendingFiles((prev) => ({ ...prev, [fileType]: [...prev[fileType], ...fetchedFiles] }));
      const newUrls = fetchedFiles.map((f) => URL.createObjectURL(f));
      setPendingUrls((prev) => ({ ...prev, [fileType]: [...prev[fileType], ...newUrls] }));
    } catch (err: any) {
      if (err.message && err.message.includes("User cancelled")) return;
      toast({ title: "Camera Error", description: err.message, variant: "destructive" });
    }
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

      if (success && finalPatientId) {
        try {
          const types: ("photos" | "xrays" | "scans")[] = ["photos", "xrays", "scans"];
          for (const type of types) {
            if (pendingFiles[type].length > 0) {
              const newUrls: string[] = [];
              for (const file of pendingFiles[type]) {
                const url = await uploadPatientFile(clinicId, finalPatientId, file, user.uid, type);
                if (url) newUrls.push(url);
              }
              if (newUrls.length > 0) {
                const existingFiles = (formData[type] as unknown as string[]) || [];
                await updatePatient(clinicId, finalPatientId, { [type]: [...existingFiles, ...newUrls] });
              }
            }
          }
        } catch (uploadErr) {
          console.error("File upload error:", uploadErr);
          toast({
            title: "File Upload Failed",
            description: "Patient saved, but some files failed to upload.",
            variant: "destructive",
          });
        }
      }

      if (success && finalPatientId) {
        const wasEdit = !!editingPatientId;
        setFormData(initialPatientData);
        setAge("");
        onOpenChange(false);
        setPendingFiles({ photos: [], xrays: [], scans: [] });
        setPendingUrls({ photos: [], xrays: [], scans: [] });
        onSuccess?.(finalPatientId, wasEdit);
      } else {
        toast({
          title: `Error ${editingPatientId ? "Updating" : "Adding"} Patient`,
          description: "An unexpected error occurred. The operation may have been blocked by security rules.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      console.error("Error saving patient:", err);
      toast({
        title: `Error ${editingPatientId ? "Updating" : "Adding"} Patient`,
        description: err.message || "An unexpected error occurred. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          requestClosePatientForm();
        } else {
          onOpenChange(true);
        }
      }}
    >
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
          <DialogTitle className="text-base sm:text-xl font-bold">
            {editingPatientId ? "Edit Patient Details" : "Add New Patient"}
          </DialogTitle>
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
                <div className="space-y-1">
                  <Label htmlFor="firstName" className="text-xs sm:text-sm font-medium">
                    First Name *
                  </Label>
                  <Input
                    id="firstName"
                    name="firstName"
                    value={formData.firstName}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lastName" className="text-xs sm:text-sm font-medium">
                    Last Name *
                  </Label>
                  <Input
                    id="lastName"
                    name="lastName"
                    value={formData.lastName}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                  <div className="space-y-1">
                    <Label htmlFor="dateOfBirth" className="text-xs sm:text-sm font-medium">
                      Date of Birth *
                    </Label>
                    <DatePicker
                      id="dateOfBirth"
                      value={formData.dateOfBirth}
                      onChange={(val) => setFormData((prev) => ({ ...prev, dateOfBirth: val }))}
                      maxDate={new Date()}
                      fromYear={1930}
                      disabled={isSubmitting}
                      className="h-8 sm:h-9 text-xs sm:text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="age" className="text-xs sm:text-sm font-medium">
                      or Age (in years)
                    </Label>
                    <Input
                      id="age"
                      name="age"
                      type="number"
                      value={age}
                      onChange={handleAgeChange}
                      onBlur={handleAgeBlur}
                      placeholder="e.g., 35"
                      disabled={isSubmitting}
                      className="h-8 sm:h-9 text-xs sm:text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gender" className="text-xs sm:text-sm font-medium">
                    Gender *
                  </Label>
                  <Select name="gender" value={formData.gender} onValueChange={handleSelectChange} disabled={isSubmitting}>
                    <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm">
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Male">Male</SelectItem>
                      <SelectItem value="Female">Female</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="contactNumber" className="text-xs sm:text-sm font-medium">
                    Contact Number *
                  </Label>
                  <Input
                    id="contactNumber"
                    name="contactNumber"
                    value={formData.contactNumber}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="whatsappId" className="text-xs sm:text-sm font-medium">
                    WhatsApp ID (Optional)
                  </Label>
                  <Input
                    id="whatsappId"
                    name="whatsappId"
                    value={formData.whatsappId || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="email" className="text-xs sm:text-sm font-medium">
                    Email (Optional)
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={formData.email || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="address" className="text-xs sm:text-sm font-medium">
                    Address (Optional)
                  </Label>
                  <Textarea
                    id="address"
                    name="address"
                    value={formData.address || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="occupation" className="text-xs sm:text-sm font-medium">
                    Occupation (Optional)
                  </Label>
                  <Input
                    id="occupation"
                    name="occupation"
                    value={formData.occupation || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bloodGroup" className="text-xs sm:text-sm font-medium">
                    Blood Group (Optional)
                  </Label>
                  <Input
                    id="bloodGroup"
                    name="bloodGroup"
                    value={formData.bloodGroup || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
              </div>
              <div className="flex items-start space-x-2 mt-3 pt-1">
                <Checkbox
                  id="isConsult"
                  checked={formData.isConsult}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, isConsult: !!checked }))}
                />
                <div className="grid gap-1 leading-none">
                  <Label htmlFor="isConsult" className="text-xs sm:text-sm cursor-pointer">
                    This is a consultation patient from another clinic
                  </Label>
                </div>
              </div>
              {formData.isConsult && (
                <div className="space-y-1 pl-5 pt-2">
                  <Label htmlFor="consultLocation" className="text-xs sm:text-sm font-medium">
                    Consult Location / Clinic Name
                  </Label>
                  <Input
                    id="consultLocation"
                    name="consultLocation"
                    value={formData.consultLocation || ""}
                    onChange={handleInputChange}
                    placeholder="e.g., City General Hospital"
                    className="h-8 sm:h-9 text-xs sm:text-sm"
                  />
                </div>
              )}
            </div>

            {/* Medical & Dental History */}
            <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
              <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                <BriefcaseMedical className="h-3.5 w-3.5 text-primary" />
                <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">
                  Medical & Dental History
                </h4>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                <div className="space-y-1">
                  <Label htmlFor="allergies" className="text-xs sm:text-sm font-medium">
                    Allergies (Optional)
                  </Label>
                  <Textarea
                    id="allergies"
                    name="allergies"
                    value={formData.allergies || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    placeholder="e.g., Penicillin, Latex"
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="medicalHistory" className="text-xs sm:text-sm font-medium">
                    Medical History (Optional)
                  </Label>
                  <Textarea
                    id="medicalHistory"
                    name="medicalHistory"
                    value={formData.medicalHistory || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    placeholder="e.g., Diabetes, Hypertension"
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="dentalHistory" className="text-xs sm:text-sm font-medium">
                    Dental History (Optional)
                  </Label>
                  <Textarea
                    id="dentalHistory"
                    name="dentalHistory"
                    value={formData.dentalHistory || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    placeholder="e.g., Previous extractions, braces"
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>
              </div>
            </div>

            {/* Diagnosis & Treatment Plan */}
            <div className="rounded-lg bg-card/60 sm:bg-transparent border sm:border-0 p-2.5 sm:p-0">
              <div className="flex items-center gap-1.5 mb-2.5 pb-1 border-b border-border/60">
                <FileText className="h-3.5 w-3.5 text-primary" />
                <h4 className="text-xs sm:text-sm font-semibold tracking-wide text-foreground">
                  Diagnosis & Treatment Plan
                </h4>
              </div>
              <div className="space-y-2.5 sm:space-y-3.5">
                <div className="space-y-1">
                  <Label htmlFor="diagnosis" className="text-xs sm:text-sm font-medium">
                    Diagnosis
                  </Label>
                  <Textarea
                    id="diagnosis"
                    name="diagnosis"
                    value={formData.diagnosis || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="treatmentPlan" className="text-xs sm:text-sm font-medium">
                    Treatment Plan
                  </Label>
                  <Textarea
                    id="treatmentPlan"
                    name="treatmentPlan"
                    value={formData.treatmentPlan || ""}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                    className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5"
                  />
                </div>

                <div className="space-y-1.5 pt-1">
                  <Label className="text-xs sm:text-sm font-medium">Initial Dental Chart</Label>
                  <div className="border rounded-md p-1.5 sm:p-3 bg-slate-50/50 dark:bg-[#1C1C1C] overflow-hidden max-w-full">
                    <DentalChart
                      markedTeeth={formData.markedTeeth || []}
                      onTeethChange={(teeth) => setFormData((prev) => ({ ...prev, markedTeeth: teeth }))}
                      stagedObservations={formData.stagedObservations || []}
                      onObservationsChange={(obs) => setFormData((prev) => ({ ...prev, stagedObservations: obs }))}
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
                  { type: "photos", label: "Patient Photos", desc: "Max 5 MB per image. JPG, PNG, WebP." },
                  { type: "xrays", label: "X-Rays / Radiographs", desc: "Max 5 MB per image. JPG, PNG, DICOM." },
                  { type: "scans", label: "Intraoral Scans", desc: "Max 20 MB per file. PLY, OBJ, STL." },
                ].map(({ type, label, desc }) => {
                  const fileType = type as "photos" | "xrays" | "scans";
                  const existingUrls = (formData[fileType] as unknown as string[]) || [];
                  const pendingTypeUrls = pendingUrls[fileType] || [];

                  return (
                    <div key={fileType} className="space-y-2 p-2 sm:p-3 rounded-lg bg-muted/20 border border-border/50">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs sm:text-sm font-semibold text-foreground">{label}</h5>
                        <span className="text-2xs text-muted-foreground">{desc}</span>
                      </div>
                      {existingUrls.length > 0 && (
                        <div className="space-y-1">
                          <Label className="text-2xs text-muted-foreground font-semibold uppercase">Saved files</Label>
                          <div className="flex flex-wrap gap-1.5">
                            {existingUrls.map((url, i) => (
                              <div
                                key={i}
                                className="relative group w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden border border-border bg-muted"
                              >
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
                      {pendingTypeUrls.length > 0 && (
                        <div className="space-y-1">
                          <Label className="text-2xs text-muted-foreground font-semibold uppercase">
                            New files (unsaved)
                          </Label>
                          <div className="flex flex-wrap gap-1.5">
                            {pendingTypeUrls.map((url, i) => (
                              <div
                                key={i}
                                className="relative group w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden border-2 border-dashed border-primary/40 bg-muted"
                              >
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
                      <input
                        id={`form-${fileType}-upload-input`}
                        type="file"
                        accept={fileType === "scans" ? ".ply,.obj,.stl" : "image/*,.dicom"}
                        multiple
                        className="hidden"
                        onChange={(e) => handleFileSelect(e, fileType)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (Capacitor.isNativePlatform() && fileType !== "scans") {
                            handleNativeFilePicker(fileType);
                          } else {
                            document.getElementById(`form-${fileType}-upload-input`)?.click();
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
            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => requestClosePatientForm()}>
              Cancel
            </Button>
            <Button type="submit" size="sm" className="h-8 text-xs" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {isSubmitting ? "Saving..." : editingPatientId ? "Save Changes" : "Add Patient"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
