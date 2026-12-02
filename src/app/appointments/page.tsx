

'use client';

import { useState, type FormEvent, useEffect, useMemo, useCallback } from 'react';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Appointment, Patient, Doctor, Procedure, AppointmentProcedureDetail, Transaction } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { CalendarDays, BellRing, PlusCircle, Trash2, Edit3, Search, UserPlus, ChevronLeft, ChevronRight, CalendarIcon, Stethoscope } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter as AlertDialogFooterCustom, AlertDialogHeader as AlertDialogHeaderCustom, AlertDialogTitle as AlertDialogTitleCustom, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format, isSameDay, startOfWeek, endOfWeek, addDays, addWeeks, addMonths, eachDayOfInterval, isSameMonth, differenceInMinutes, isToday } from 'date-fns';
import { useUser, useFirestore } from '@/firebase';
import { ClinicSetupAlert } from "@/components/ClinicSetupAlert";
import { collection, onSnapshot, query } from 'firebase/firestore';
import { addPatient, updatePatient } from '@/services/patient-service';
import { addAppointment, updateAppointment, deleteAppointment } from '@/services/appointment-service';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProcedureSubprocedureSelector, AppointmentProcedureCardProgress } from '@/components/appointments/procedure-subprocedure-selector';
import { PatientBillingSummary } from '@/components/appointments/patient-billing-summary';
import { getPresetSubProcedures, reconcileSubProcedures } from '@/lib/procedure-presets';
import { useFormDiscardGuard } from '@/components/ui/form-discard-warning';

const initialAppointmentData: Omit<Appointment, 'id' | 'createdAt' | 'updatedAt' | 'patientName' | 'doctorName'> = {
  patientId: "",
  doctorId: "",
  date: new Date().toISOString().split('T')[0],
  startTime: "10:00",
  endTime: "10:30",
  procedureIds: [],
  procedureDetails: [],
  notes: "",
  status: "Scheduled",
  isConsult: false,
  consultLocation: "",
};

const workingHours = Array.from({ length: 12 }, (_, i) => i + 8); // 8 AM to 7 PM (8..19)

const timeToPosition = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  const totalMinutes = (hours * 60) + minutes;
  const dayStartMinutes = 8 * 60;
  // clamp so appointments outside bounds don't overflow the container
  const clamped = Math.max(dayStartMinutes, Math.min(totalMinutes, dayStartMinutes + 12 * 60));
  return ((clamped - dayStartMinutes) / (12 * 60)) * 100;
};

const timeToHeight = (startTime: string, endTime: string) => {
  const start = new Date(`1970-01-01T${startTime}`);
  const end = new Date(`1970-01-01T${endTime}`);
  let diffMins = differenceInMinutes(end, start);
  // if negative or zero, set a minimum 15 minutes
  if (diffMins <= 0) diffMins = 15;
  // clamp to total view
  diffMins = Math.min(diffMins, 12 * 60);
  return (diffMins / (12 * 60)) * 100;
};

// Convert hex like #RRGGBB to rgba string with given alpha
function hexToRgba(hex: string, alpha = 1) {
  if (!hex) return `rgba(99,99,99,${alpha})`;
  const sanitized = hex.replace('#', '');
  const bigint = parseInt(sanitized.length === 3
    ? sanitized.split('').map(s => s + s).join('')
    : sanitized, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Produce column assignment for overlapping appointments within a single day column.
 * Uses clustering + greedy column assignment to ensure compact grid.
 *
 * Returns a map: id -> { colIndex, totalCols }
 */
function computeColumnsForDay(appts: Appointment[]) {
  // Convert to objects with start/end Date for sorting
  const items = appts.map(a => ({
    ...a,
    startDate: new Date(`1970-01-01T${a.startTime}`),
    endDate: new Date(`1970-01-01T${a.endTime}`),
  })).sort((x, y) => {
    const startDiff = x.startDate.getTime() - y.startDate.getTime();
    if (startDiff !== 0) return startDiff;
    return x.endDate.getTime() - y.endDate.getTime();
  });

  const result: Record<string, { colIndex: number; totalCols: number }> = {};

  // Build clusters of overlapping appointments
  let clusters: (typeof items)[] = [];
  if (items.length > 0) {
    let currentCluster = [items[0]];
    let maxEnd = items[0].endDate;

    for (let i = 1; i < items.length; i++) {
        const item = items[i];
        if (item.startDate.getTime() < maxEnd.getTime()) {
            currentCluster.push(item);
            if (item.endDate.getTime() > maxEnd.getTime()) {
                maxEnd = item.endDate;
            }
        } else {
            clusters.push(currentCluster);
            currentCluster = [item];
            maxEnd = item.endDate;
        }
    }
    clusters.push(currentCluster);
  }

  clusters.forEach(cluster => {
      // Find max number of overlapping items at any point in time within the cluster
      const columns: Date[] = [];
      cluster.forEach(item => {
          let placed = false;
          for (let i = 0; i < columns.length; i++) {
              if (columns[i].getTime() <= item.startDate.getTime()) {
                  columns[i] = item.endDate;
                  result[item.id] = { colIndex: i, totalCols: 0 }; // totalCols to be updated later
                  placed = true;
                  break;
              }
          }
          if (!placed) {
              columns.push(item.endDate);
              result[item.id] = { colIndex: columns.length - 1, totalCols: 0 };
          }
      });
      const totalCols = columns.length;
      cluster.forEach(item => {
          if (result[item.id]) {
              result[item.id].totalCols = totalCols;
          }
      });
  });

  return result;
}

const AppointmentList = ({ appointments, title, searchQuery, onSearchChange, onEdit, onDelete, procedures = [] }: { appointments: Appointment[]; title: string; searchQuery: string; onSearchChange: (q: string) => void; onEdit: (app: Appointment) => void; onDelete: (app: Appointment) => void; procedures?: Procedure[]; }) => {
  return (
    <div className="space-y-3 mt-4">
      {/* Search Input Bar without redundant title banner */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search appointments by patient, doctor, or status..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-9 sm:pl-10 h-9 sm:h-10 text-xs sm:text-sm"
        />
      </div>

      {appointments.length === 0 ? (
        <Card className="border-border/70 shadow-none">
          <CardContent className="py-8 text-center">
            <p className="text-muted-foreground text-xs sm:text-sm">
              {searchQuery ? "No appointments match your search." : "No appointments scheduled for this period."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile Card List (Clear visual hierarchy & self-contained card container) */}
          <div className="space-y-2.5 sm:hidden">
            {appointments.map(app => (
              <div 
                key={app.id} 
                onClick={() => onEdit(app)}
                className="rounded-xl border border-border/80 bg-card p-3 shadow-xs active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-sm text-foreground truncate">{app.patientName}</h4>
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                      <span>{app.doctorName}</span>
                      <span>&bull;</span>
                      <span>{format(new Date(app.date), 'dd/MM/yyyy')}</span>
                    </p>
                  </div>
                  <Badge variant={
                    app.status === 'Completed' ? 'secondary' :
                      app.status === 'Confirmed' ? 'default' :
                        app.status === 'Cancelled' || app.status === 'Missed' ? 'destructive' :
                          'outline'
                  } className="text-2xs shrink-0">{app.status}</Badge>
                </div>

                {/* Subprocedure Progress Bar on Mobile Card */}
                <AppointmentProcedureCardProgress
                  procedureDetails={app.procedureDetails}
                  procedureIds={app.procedureIds}
                  allProcedures={procedures}
                />

                <div className="mt-2.5 pt-2 border-t border-border/50 flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground/90 bg-muted/50 px-2 py-0.5 rounded text-2xs">
                    {app.startTime} - {app.endTime}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onEdit(app)}>
                      <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10" onClick={() => onDelete(app)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View */}
          <Card className="hidden sm:block border-border/80 shadow-xs">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Doctor</TableHead>
                    <TableHead>Procedure &amp; Progress</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {appointments.map(app => (
                    <TableRow key={app.id}>
                      <TableCell>{format(new Date(app.date), 'dd/MM/yyyy')}</TableCell>
                      <TableCell>{app.startTime} - {app.endTime}</TableCell>
                      <TableCell className="font-medium">{app.patientName}</TableCell>
                      <TableCell>{app.doctorName}</TableCell>
                      <TableCell className="max-w-[220px]">
                        <AppointmentProcedureCardProgress
                          procedureDetails={app.procedureDetails}
                          procedureIds={app.procedureIds}
                          allProcedures={procedures}
                          className="mt-0 pt-0 border-t-0"
                        />
                      </TableCell>
                      <TableCell>
                        <Badge variant={
                          app.status === 'Completed' ? 'secondary' :
                            app.status === 'Confirmed' ? 'default' :
                              app.status === 'Cancelled' || app.status === 'Missed' ? 'destructive' :
                                'outline'
                        }>{app.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => onEdit(app)}>
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => onDelete(app)} className="text-destructive hover:text-destructive hover:bg-destructive/10">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

const QuickAddPatientForm = ({ onPatientAdded, user, clinicId }: { onPatientAdded: (patientId: string) => void; user: any; clinicId: string }) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const handleQuickSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || !clinicId) {
      toast({ title: "Error", description: "You must be logged in to a clinic.", variant: "destructive" });
      return;
    }
    if (!firstName || !lastName || !contactNumber) {
      toast({ title: "Error", description: "First name, last name, and contact number are required.", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);
    try {
      const patientId = await addPatient(clinicId, {
        firstName,
        lastName,
        contactNumber,
        dateOfBirth: new Date().toISOString().split('T')[0],
        gender: 'Other',
      });
      if (patientId) {
        toast({ title: "Patient Added", description: `${firstName} ${lastName} has been added.` });
        onPatientAdded(patientId);
      } else {
        toast({ title: "Error", description: "Could not add patient.", variant: "destructive" });
      }
    } catch (error) {
      console.error("Error adding patient quickly:", error);
      toast({ title: "Error", description: "An unexpected error occurred.", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleQuickSubmit} className="space-y-3 pt-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
        <div className="space-y-1">
          <Label htmlFor="quickFirstName" className="text-xs sm:text-sm font-medium">First Name *</Label>
          <Input id="quickFirstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="quickLastName" className="text-xs sm:text-sm font-medium">Last Name *</Label>
          <Input id="quickLastName" value={lastName} onChange={(e) => setLastName(e.target.value)} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="quickContact" className="text-xs sm:text-sm font-medium">Contact Number *</Label>
        <Input id="quickContact" value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} required disabled={isSubmitting} className="h-8 sm:h-9 text-xs sm:text-sm" />
      </div>
      <DialogFooter className="pt-3 border-t flex flex-row items-center justify-end gap-2">
        <DialogClose asChild><Button type="button" variant="outline" size="sm" className="h-8 text-xs">Cancel</Button></DialogClose>
        <Button type="submit" size="sm" className="h-8 text-xs" disabled={isSubmitting}>{isSubmitting ? 'Adding...' : 'Add Patient'}</Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Red line indicator showing the current time in the schedule grid.
 * Advances smoothly with time, measuring every minute.
 */
const CurrentTimeIndicator = ({ currentTime }: { currentTime: Date | null }) => {
  if (!currentTime) return null;

  const dayStartMinutes = 8 * 60; // 8:00 AM (480)
  const totalDayMinutes = 12 * 60; // 12 hours (720)
  const dayEndMinutes = dayStartMinutes + totalDayMinutes; // 20:00 (1200)

  const currentMinutes = currentTime.getHours() * 60 + currentTime.getMinutes() + currentTime.getSeconds() / 60;

  if (currentMinutes < dayStartMinutes || currentMinutes > dayEndMinutes) {
    return null;
  }

  const topPercent = ((currentMinutes - dayStartMinutes) / totalDayMinutes) * 100;

  return (
    <div
      className="absolute left-0 right-0 z-20 pointer-events-none flex items-center -translate-y-1/2"
      style={{
        top: `${topPercent}%`,
        transition: 'top 1s linear',
      }}
    >
      {/* Red circular dot centered on the vertical grid line */}
      <div 
        className="w-2.5 h-2.5 rounded-full bg-red-600 dark:bg-red-500 -ml-[5px] shrink-0 shadow-xs pointer-events-auto cursor-pointer"
        title={`Current time: ${format(currentTime, 'hh:mm a')}`}
      />
      {/* Red horizontal line extending across the grid */}
      <div className="w-full h-[2px] bg-red-600 dark:bg-red-500" />
    </div>
  );
};

export default function AppointmentsPage() {
  const { user, clinicId, loading, clinicLoading } = useUser();
  const noClinic = user && !clinicId && !loading && !clinicLoading;

  const db = useFirestore();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isQuickAddPatientOpen, setIsQuickAddPatientOpen] = useState(false);
  const [currentAppointment, setCurrentAppointment] = useState(initialAppointmentData);
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [appointmentToDelete, setAppointmentToDelete] = useState<Appointment | null>(null);

  const [currentDate, setCurrentDate] = useState(new Date());
  const [activeTab, setActiveTab] = useState('day');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentTime, setCurrentTime] = useState<Date | null>(null);

  const isAppointmentFormDirty = useCallback(() => {
    if (editingAppointmentId) {
      const original = appointments.find(a => a.id === editingAppointmentId);
      if (!original) return false;
      return (
        currentAppointment.patientId !== original.patientId ||
        currentAppointment.doctorId !== original.doctorId ||
        currentAppointment.date !== original.date ||
        currentAppointment.startTime !== original.startTime ||
        currentAppointment.endTime !== original.endTime ||
        (currentAppointment.notes || '') !== (original.notes || '') ||
        currentAppointment.status !== original.status ||
        !!currentAppointment.isConsult !== !!original.isConsult ||
        (currentAppointment.consultLocation || '') !== (original.consultLocation || '') ||
        JSON.stringify(currentAppointment.procedureIds || []) !== JSON.stringify(original.procedureIds || []) ||
        JSON.stringify(currentAppointment.procedureDetails || []) !== JSON.stringify(original.procedureDetails || [])
      );
    }
    return (
      currentAppointment.patientId !== "" ||
      currentAppointment.doctorId !== "" ||
      (currentAppointment.notes || "").trim() !== "" ||
      (currentAppointment.procedureIds && currentAppointment.procedureIds.length > 0) ||
      (currentAppointment.procedureDetails && currentAppointment.procedureDetails.length > 0) ||
      currentAppointment.isConsult ||
      (currentAppointment.consultLocation || "").trim() !== ""
    );
  }, [editingAppointmentId, appointments, currentAppointment]);

  const { requestClose: requestCloseAppointmentForm } = useFormDiscardGuard({
    isOpen: isFormOpen,
    isDirty: isAppointmentFormDirty,
    onDiscard: () => {
      setIsFormOpen(false);
      setEditingAppointmentId(null);
      setCurrentAppointment(initialAppointmentData);
    },
  });

  useEffect(() => {
    setCurrentTime(new Date());
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 10000); // 10-second ticker to smoothly measure every minute
    return () => clearInterval(interval);
  }, []);

  const { toast } = useToast();

  const weekDays = eachDayOfInterval({
    start: startOfWeek(currentDate, { weekStartsOn: 1 }),
    end: endOfWeek(currentDate, { weekStartsOn: 1 }),
  });

  useEffect(() => {
    if (!user || !db || !clinicId) return;

    const appointmentsColRef = collection(db, 'clinics', clinicId, 'appointments');
    const unsubscribeAppointments = onSnapshot(appointmentsColRef, (snapshot) => {
      const appointmentsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Appointment))
        .sort((a, b) => {
          const dateA = new Date(`${a.date}T${a.startTime}`);
          const dateB = new Date(`${b.date}T${b.startTime}`);
          return dateA.getTime() - dateB.getTime();
        });
      setAppointments(appointmentsData);
    }, (error) => {
      console.error("Appointments subscription error:", error);
    });

    const patientsColRef = collection(db, 'clinics', clinicId, 'patients');
    const unsubscribePatients = onSnapshot(patientsColRef, (snapshot) => {
      const patientsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Patient));
      setPatients(patientsData);
    }, (error) => {
      console.error("Patients subscription error:", error);
    });

    const doctorsColRef = collection(db, 'clinics', clinicId, 'doctors');
    const unsubscribeDoctors = onSnapshot(doctorsColRef, (snapshot) => {
      const doctorsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Doctor));
      setDoctors(doctorsData);
    }, (error) => {
      console.error("Doctors subscription error:", error);
    });

    const proceduresColRef = collection(db, 'clinics', clinicId, 'procedures');
    const unsubscribeProcedures = onSnapshot(proceduresColRef, (snapshot) => {
      const proceduresData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Procedure));
      setProcedures(proceduresData);
    }, (error) => {
      console.error("Procedures subscription error:", error);
    });

    const transactionsColRef = collection(db, 'clinics', clinicId, 'transactions');
    const unsubscribeTransactions = onSnapshot(transactionsColRef, (snapshot) => {
      const transactionsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Transaction));
      setTransactions(transactionsData);
    }, (error) => {
      console.error("Transactions subscription error:", error);
    });

    return () => {
      unsubscribeAppointments();
      unsubscribePatients();
      unsubscribeDoctors();
      unsubscribeProcedures();
      unsubscribeTransactions();
    };
  }, [user, db, clinicId]);

  const appointmentsByDate = useMemo(() => {
    return appointments.reduce((acc, app) => {
      const date = app.date;
      if (!acc[date]) {
        acc[date] = [];
      }
      acc[date].push(app);
      return acc;
    }, {} as Record<string, Appointment[]>);
  }, [appointments]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setCurrentAppointment(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: keyof Omit<Appointment, 'id' | 'createdAt' | 'updatedAt'>, value: string) => {
    setCurrentAppointment(prev => {
      // If changing patientId when scheduling a new appointment (not editing an existing appointment),
      // auto-populate ongoing/active procedures from the patient's linkedProcedures
      if (name === 'patientId' && value && !editingAppointmentId) {
        const patientObj = patients.find(p => p.id === value);
        if (patientObj?.linkedProcedures && patientObj.linkedProcedures.length > 0) {
          const autoDetails: AppointmentProcedureDetail[] = patientObj.linkedProcedures.map(lp => {
            const matchedProc = procedures.find(p => (lp.procedureId && p.id === lp.procedureId) || p.name.trim().toLowerCase() === lp.procedureName.trim().toLowerCase());
            const procId = matchedProc ? matchedProc.id : (lp.procedureId || lp.procedureName || `proc-${Date.now()}`);
            const steps = reconcileSubProcedures(lp.subProcedures, lp.procedureName).map(s => {
              const cleanedStep: ProcedureSubStep = {
                name: s.name,
                completed: !!s.completed,
              };
              if (s.completed && s.completedAt) cleanedStep.completedAt = s.completedAt;
              if (s.notes) cleanedStep.notes = s.notes;
              if (s.isCustom) cleanedStep.isCustom = true;
              return cleanedStep;
            });
            const detail: AppointmentProcedureDetail = {
              procedureId: procId,
              procedureName: lp.procedureName || matchedProc?.name || 'Procedure',
              subProcedures: steps,
            };
            if (lp.toothNumber) detail.toothNumber = lp.toothNumber;
            return detail;
          });
          const autoIds = autoDetails.map(ad => ad.procedureId).filter(Boolean);
          return {
            ...prev,
            patientId: value,
            procedureDetails: autoDetails,
            procedureIds: autoIds,
          };
        } else {
          return {
            ...prev,
            patientId: value,
            procedureDetails: [],
            procedureIds: [],
          };
        }
      }
      return { ...prev, [name]: value };
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || !db || !clinicId) {
      toast({ title: "Error", description: "You must be logged in to a clinic.", variant: "destructive" });
      return;
    }
    if (!currentAppointment.patientId || !currentAppointment.doctorId || !currentAppointment.date || !currentAppointment.startTime || !currentAppointment.endTime) {
      toast({ title: "Error", description: "Patient, Doctor, Date, Start Time and End Time are required.", variant: "destructive" });
      return;
    }

    const patient = patients.find(p => p.id === currentAppointment.patientId);
    const doctor = doctors.find(d => d.id === currentAppointment.doctorId);

    // Sanitize procedure details & IDs so there are never undefined keys or array elements
    const sanitizedProcedureDetails: AppointmentProcedureDetail[] = (currentAppointment.procedureDetails || []).map(pd => {
      const pObj = procedures.find(p => (pd.procedureId && p.id === pd.procedureId) || p.name.trim().toLowerCase() === pd.procedureName?.trim().toLowerCase());
      const procId = pObj ? pObj.id : (pd.procedureId || pd.procedureName || `proc-${Date.now()}`);
      const detail: AppointmentProcedureDetail = {
        procedureId: procId,
        procedureName: pd.procedureName || pObj?.name || 'Procedure',
        subProcedures: (pd.subProcedures || []).map(s => {
          const step: ProcedureSubStep = {
            name: s.name,
            completed: !!s.completed,
          };
          if (s.completed && s.completedAt) step.completedAt = s.completedAt;
          if (s.notes) step.notes = s.notes;
          if (s.isCustom) step.isCustom = true;
          return step;
        }),
      };
      if (pd.toothNumber) detail.toothNumber = pd.toothNumber;
      if (pd.notes) detail.notes = pd.notes;
      return detail;
    });

    const sanitizedProcedureIds = (currentAppointment.procedureIds || [])
      .concat(sanitizedProcedureDetails.map(d => d.procedureId))
      .filter((id, index, self) => Boolean(id) && self.indexOf(id) === index);

    const appointmentPayload: Omit<Appointment, 'id' | 'createdAt' | 'updatedAt'> & { clinicId: string } = {
      ...currentAppointment,
      clinicId: clinicId,
      patientName: patient ? `${patient.firstName} ${patient.lastName}` : 'N/A',
      doctorName: doctor ? doctor.name : 'N/A',
      procedureDetails: sanitizedProcedureDetails,
      procedureIds: sanitizedProcedureIds,
    };

    try {
        if (editingAppointmentId) {
          await updateAppointment(clinicId, editingAppointmentId, appointmentPayload);
          toast({ title: "Appointment Updated", description: "The appointment details have been updated." });
        } else {
          await addAppointment(clinicId, appointmentPayload);
          toast({ title: "Appointment Scheduled", description: "The new appointment has been added to the schedule." });
        }

        // Sync procedure subprocedure progress with patient's linkedProcedures
        if (patient && sanitizedProcedureDetails.length > 0) {
          const existingLinked = patient.linkedProcedures || [];
          const updatedLinked = [...existingLinked];
          const stampDate = currentAppointment.date || new Date().toISOString();
          
          sanitizedProcedureDetails.forEach(pd => {
            const matchIdx = updatedLinked.findIndex(lp =>
              (lp.procedureId && pd.procedureId && lp.procedureId === pd.procedureId) ||
              (lp.procedureName && pd.procedureName && lp.procedureName.trim().toLowerCase() === pd.procedureName.trim().toLowerCase())
            );
            const normalizedSteps: ProcedureSubStep[] = (pd.subProcedures || []).map(s => {
              const step: ProcedureSubStep = {
                name: s.name,
                completed: !!s.completed,
              };
              if (s.completed) {
                step.completedAt = s.completedAt || stampDate;
              }
              if (s.notes) step.notes = s.notes;
              if (s.isCustom) step.isCustom = true;
              return step;
            });

            if (matchIdx >= 0) {
              updatedLinked[matchIdx] = {
                ...updatedLinked[matchIdx],
                subProcedures: normalizedSteps,
              };
            } else {
              const pObj = procedures.find(p => (pd.procedureId && p.id === pd.procedureId) || p.name.trim().toLowerCase() === pd.procedureName?.trim().toLowerCase());
              const newLinked: LinkedProcedure = {
                procedureId: pd.procedureId || `proc-${Date.now()}`,
                procedureName: pd.procedureName || pObj?.name || 'Procedure',
                cost: pObj?.cost || 0,
                date: stampDate,
                quantity: 1,
                subProcedures: normalizedSteps,
              };
              if (pd.toothNumber) newLinked.toothNumber = pd.toothNumber;
              updatedLinked.push(newLinked);
            }
          });

          await updatePatient(clinicId, patient.id, { linkedProcedures: updatedLinked });
        }

        setIsFormOpen(false);
        setEditingAppointmentId(null);
        setCurrentAppointment(initialAppointmentData);
    } catch (error) {
        console.error('Failed to save appointment', error);
        toast({ title: "Error", description: "Could not save appointment.", variant: "destructive" });
    }
  };

  const handleEdit = (appointment: Appointment) => {
    setEditingAppointmentId(appointment.id);

    // If appointment has procedureDetails, use them (reconciled to new smaller preset); if not, build from procedureIds
    let initialDetails: AppointmentProcedureDetail[] = (appointment.procedureDetails || []).map(pd => ({
      ...pd,
      subProcedures: reconcileSubProcedures(pd.subProcedures, pd.procedureName),
    }));
    if ((!initialDetails || initialDetails.length === 0) && appointment.procedureIds && appointment.procedureIds.length > 0) {
      initialDetails = appointment.procedureIds.map(id => {
        const pObj = procedures.find(p => p.id === id);
        const name = pObj?.name || "Procedure";
        return {
          procedureId: id,
          procedureName: name,
          subProcedures: getPresetSubProcedures(name).map(stepName => ({ name: stepName, completed: false })),
        };
      });
    }

    setCurrentAppointment({
      patientId: appointment.patientId,
      doctorId: appointment.doctorId || "",
      date: appointment.date,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      procedureIds: appointment.procedureIds || [],
      procedureDetails: initialDetails,
      notes: appointment.notes || "",
      status: appointment.status,
      isConsult: !!appointment.isConsult,
      consultLocation: appointment.consultLocation || "",
    });
    setIsFormOpen(true);
  };

  const handleDelete = async () => {
    if (appointmentToDelete && clinicId) {
      try {
        await deleteAppointment(clinicId, appointmentToDelete.id);
        toast({ title: "Appointment Cancelled", description: "The appointment has been removed from the schedule." });
      } catch (error) {
        console.error('Failed to delete appointment', error);
        toast({ title: "Error", description: "Could not delete appointment.", variant: "destructive" });
      } finally {
        setAppointmentToDelete(null);
      }
    }
  };

  const handleEditDelete = () => {
    if (editingAppointmentId) {
      const app = appointments.find(a => a.id === editingAppointmentId);
      if (app) {
        setAppointmentToDelete(app);
        setIsFormOpen(false);
      }
    }
  };

  const handleStatusChange = async (appointmentId: string, newStatus: Appointment['status']) => {
    if (clinicId) {
      try {
        await updateAppointment(clinicId, appointmentId, { status: newStatus });
        toast({ title: "Status Updated", description: `Appointment marked as ${newStatus}.` });
      } catch (error) {
         toast({ title: "Error", description: "Could not update status.", variant: "destructive" });
      }
    }
  };

  const openAddForm = () => {
    setEditingAppointmentId(null);
    setCurrentAppointment(initialAppointmentData);
    setIsFormOpen(true);
  }

  const getDoctorColor = (doctorId?: string) => {
    const d = doctors.find(x => x.id === doctorId);
    return d?.color || '#6B7280';
  };

  const DayWithAppointments = ({ date }: { date: Date }) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    const dayAppointments = appointmentsByDate[dateStr] || [];

    const dayContent = (
      <div
        onClick={(e) => { e.stopPropagation(); setCurrentDate(date); }}
        className="relative w-full h-full flex items-center justify-center"
      >
        {format(date, 'd')}
        {dayAppointments.length > 0 && (
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 h-1.5 w-1.5 rounded-full bg-primary"></span>
        )}
      </div>
    );

    if (dayAppointments.length === 0) return dayContent;

    return (
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="w-full h-full p-0 m-0 bg-transparent border-none">
            {dayContent}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <div className="grid gap-4">
            <div className="space-y-2">
              <h4 className="font-medium leading-none">Appointments for {format(date, 'dd/MM/yyyy')}</h4>
              <p className="text-sm text-muted-foreground">{dayAppointments.length} appointment(s) scheduled.</p>
            </div>
            <div className="grid gap-2">
              {dayAppointments.map(app => (
                <div key={app.id} className="text-sm">
                  <strong>{app.startTime}</strong>: {app.patientName} with {app.doctorName}
                </div>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    );
  };

  const visibleAppointments = useMemo(() => {
    let baseList: Appointment[] = [];
    if (activeTab === 'day') {
      baseList = appointments.filter(app => isSameDay(new Date(app.date), currentDate));
    } else if (activeTab === 'week') {
      const start = startOfWeek(currentDate, { weekStartsOn: 1 });
      const end = endOfWeek(currentDate, { weekStartsOn: 1 });
      baseList = appointments.filter(app => {
        const appDate = new Date(app.date);
        return appDate >= start && appDate <= end;
      });
    } else if (activeTab === 'month') {
      baseList = appointments.filter(app => isSameMonth(new Date(app.date), currentDate));
    }

    if (searchQuery.trim() === '') {
      return baseList;
    }

    const q = searchQuery.toLowerCase();
    return baseList.filter(app =>
      (app.patientName?.toLowerCase() || '').includes(q) ||
      (app.doctorName?.toLowerCase() || '').includes(q) ||
      (app.notes?.toLowerCase() || '').includes(q) ||
      (app.status?.toLowerCase() || '').includes(q)
    );
  }, [appointments, currentDate, activeTab, searchQuery]);

  const listTitle = useMemo(() => {
    if (activeTab === 'day') return `Agenda for ${format(currentDate, 'dd/MM/yyyy')}`;
    if (activeTab === 'week') return `Agenda for Week of ${format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'MMM d')}`;
    if (activeTab === 'month') return `Agenda for ${format(currentDate, 'MMMM yyyy')}`;
    return 'Agenda';
  }, [currentDate, activeTab]);

  const handleDateNavigation = (direction: 'prev' | 'next') => {
    const increment = direction === 'next' ? 1 : -1;
    if (activeTab === 'day') setCurrentDate(addDays(currentDate, increment));
    if (activeTab === 'week') setCurrentDate(addWeeks(currentDate, increment));
    if (activeTab === 'month') setCurrentDate(addMonths(currentDate, increment));
  };

  return (
    <TooltipProvider>
      <div className="space-y-4 sm:space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 no-print">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center">
            <CalendarDays className="mr-2 sm:mr-3 h-7 w-7 sm:h-8 sm:w-8 text-special2" />
            Appointments
          </h1>
          <Button onClick={openAddForm} disabled={!user || !!noClinic} className="h-9 sm:h-10 text-xs sm:text-sm px-3 sm:px-4">
            <PlusCircle className="mr-1.5 sm:mr-2 h-4 w-4" />
            <span className="sm:hidden">Add Appt</span>
            <span className="hidden sm:inline">Add New Appointment</span>
          </Button>
        </div>

        {noClinic && <ClinicSetupAlert sectionName="Appointments" />}

        <Dialog open={isFormOpen} onOpenChange={(isOpen) => {
          if (!isOpen) {
            requestCloseAppointmentForm();
          } else {
            setIsFormOpen(true);
          }
        }}>
          <DialogContent
            onPointerDownOutside={(e) => {
              if (isAppointmentFormDirty()) {
                e.preventDefault();
                requestCloseAppointmentForm();
              }
            }}
            onCloseClick={(e) => {
              if (isAppointmentFormDirty()) {
                e.preventDefault();
                requestCloseAppointmentForm();
              }
            }}
            className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-[525px] max-h-[92vh] rounded-2xl sm:rounded-xl p-3 sm:p-6 flex flex-col gap-0 shadow-2xl border border-border/80 overflow-hidden"
          >
            <DialogHeader className="px-1 pt-0.5 pb-2.5 sm:pb-4 border-b shrink-0">
              <DialogTitle className="text-base sm:text-xl font-bold">{editingAppointmentId ? 'Edit Appointment' : 'Schedule New Appointment'}</DialogTitle>
              <CardDescription className="text-xs sm:text-sm text-muted-foreground mt-0.5">Fill in the details for the appointment.</CardDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-1 sm:px-2 py-2.5 sm:py-4 space-y-3 sm:space-y-3.5">
                <div className="space-y-1">
                  <Label htmlFor="patientId" className="text-xs sm:text-sm font-medium">Patient *</Label>
                  <div className="flex gap-2">
                    <Select name="patientId" value={currentAppointment.patientId} onValueChange={(val) => handleSelectChange('patientId', val)} required>
                      <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm"><SelectValue placeholder="Select Patient" /></SelectTrigger>
                      <SelectContent>{patients.map(p => <SelectItem key={p.id} value={p.id}>{p.firstName} {p.lastName} {p.isConsult ? '(Consult)' : ''}</SelectItem>)}</SelectContent>
                    </Select>
                    <Dialog open={isQuickAddPatientOpen} onOpenChange={setIsQuickAddPatientOpen}>
                      <DialogTrigger asChild>
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" aria-label="Add new patient">
                          <UserPlus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-3.5 sm:p-6 shadow-2xl border border-border/80">
                        <DialogHeader className="pb-2 border-b">
                          <DialogTitle className="text-base sm:text-lg">Quick Add Patient</DialogTitle>
                          <CardDescription className="text-xs">Add a new patient for OPD.</CardDescription>
                        </DialogHeader>
                        {clinicId && <QuickAddPatientForm user={user} clinicId={clinicId} onPatientAdded={(patientId) => {
                          handleSelectChange('patientId', patientId);
                          setIsQuickAddPatientOpen(false);
                        }} />}
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="doctorId" className="text-xs sm:text-sm font-medium">Doctor *</Label>
                  <Select name="doctorId" value={currentAppointment.doctorId || ''} onValueChange={(val) => handleSelectChange('doctorId', val)} required>
                    <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm"><SelectValue placeholder="Select Doctor" /></SelectTrigger>
                    <SelectContent>{doctors.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                  <div className="space-y-1">
                    <Label htmlFor="date" className="text-xs sm:text-sm font-medium">Date *</Label>
                    <Popover modal={true} open={isDatePickerOpen} onOpenChange={setIsDatePickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          id="date"
                          type="button"
                          variant="outline"
                          className={cn(
                            "w-full justify-start text-left font-normal h-8 sm:h-9 text-xs sm:text-sm",
                            !currentAppointment.date && "text-muted-foreground"
                          )}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                          {currentAppointment.date
                            ? format(new Date(`${currentAppointment.date}T00:00:00`), "dd/MM/yyyy")
                            : <span>Pick a date</span>}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 z-[60]" align="start">
                        <Calendar
                          mode="single"
                          selected={currentAppointment.date ? new Date(`${currentAppointment.date}T00:00:00`) : undefined}
                          onSelect={(date) => {
                            if (date) {
                              setCurrentAppointment(prev => ({ ...prev, date: format(date, 'yyyy-MM-dd') }));
                              setIsDatePickerOpen(false);
                            }
                          }}
                          initialFocus
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="status" className="text-xs sm:text-sm font-medium">Status *</Label>
                    <Select name="status" value={currentAppointment.status} onValueChange={(val: Appointment['status']) => handleSelectChange('status', val)} required>
                      <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(['Scheduled', 'Confirmed', 'Completed', 'Cancelled', 'Missed', 'Postponed'] as Appointment['status'][]).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                  <div className="space-y-1"><Label htmlFor="startTime" className="text-xs sm:text-sm font-medium">Start Time *</Label><Input id="startTime" name="startTime" type="time" value={currentAppointment.startTime} onChange={handleInputChange} required className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                  <div className="space-y-1"><Label htmlFor="endTime" className="text-xs sm:text-sm font-medium">End Time *</Label><Input id="endTime" name="endTime" type="time" value={currentAppointment.endTime} onChange={handleInputChange} required className="h-8 sm:h-9 text-xs sm:text-sm" /></div>
                </div>
                <div className="items-start flex space-x-2 pt-1">
                  <Checkbox id="isConsult" checked={currentAppointment.isConsult} onCheckedChange={(checked) => setCurrentAppointment(prev => ({ ...prev, isConsult: !!checked }))} />
                  <div className="grid gap-1 leading-none"><Label htmlFor="isConsult" className="text-xs sm:text-sm font-medium cursor-pointer">This is a consultation appointment</Label></div>
                </div>

                {currentAppointment.isConsult && (
                  <div className="space-y-1 pl-5 pt-1">
                    <Label htmlFor="consultLocation" className="text-xs sm:text-sm font-medium">Consult Location / Clinic Name</Label>
                    <Input id="consultLocation" name="consultLocation" value={currentAppointment.consultLocation || ''} onChange={handleInputChange} placeholder="e.g., City General Hospital" className="h-8 sm:h-9 text-xs sm:text-sm" />
                  </div>
                )}

                <ProcedureSubprocedureSelector
                  allProcedures={procedures}
                  selectedPatientId={currentAppointment.patientId}
                  currentProcedureDetails={currentAppointment.procedureDetails || []}
                  currentProcedureIds={currentAppointment.procedureIds || []}
                  appointments={appointments}
                  currentAppointmentId={editingAppointmentId}
                  patients={patients}
                  onProcedureDetailsChange={(details, ids) => {
                    setCurrentAppointment(prev => ({
                      ...prev,
                      procedureDetails: details,
                      procedureIds: ids,
                    }));
                  }}
                />
                <div className="space-y-1"><Label htmlFor="notes" className="text-xs sm:text-sm font-medium">Additional Notes (Optional)</Label><Textarea id="notes" name="notes" value={currentAppointment.notes || ''} onChange={handleInputChange} placeholder="Any specific instructions or details for the appointment." className="min-h-[44px] sm:min-h-[56px] text-xs sm:text-sm py-1.5" /></div>

                {/* Patient Billing Summary: Billable | Paid | Due */}
                <PatientBillingSummary
                  patientId={currentAppointment.patientId}
                  patients={patients}
                  currentProcedureDetails={currentAppointment.procedureDetails || []}
                  currentProcedureIds={currentAppointment.procedureIds || []}
                  allProcedures={procedures}
                  transactions={transactions}
                  clinicId={clinicId}
                />
              </div>
              <DialogFooter className="px-1 pt-2.5 pb-0.5 border-t shrink-0 flex flex-row justify-between items-center w-full bg-background">
                <div>
                  {editingAppointmentId && (
                    <Button type="button" variant="destructive" size="sm" className="h-8 text-xs px-2.5" onClick={handleEditDelete}>
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => requestCloseAppointmentForm()}>Cancel</Button>
                  <Button type="submit" size="sm" className="h-8 text-xs">{editingAppointmentId ? 'Save Changes' : 'Schedule Appointment'}</Button>
                </div>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Tabs defaultValue="day" className="w-full" onValueChange={setActiveTab}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="w-full flex justify-center">
              <TabsList>
                <TabsTrigger value="day">Day</TabsTrigger>
                <TabsTrigger value="week">Week</TabsTrigger>
                <TabsTrigger value="month">Month</TabsTrigger>
              </TabsList>
            </div>
            <div className="flex items-center gap-2 w-full justify-center">
              <Button variant="outline" size="icon" onClick={() => handleDateNavigation('prev')}><ChevronLeft className="h-4 w-4" /></Button>
              <span className="font-semibold text-center w-48">
                {activeTab === 'day' && (isToday(currentDate) ? 'Today' : format(currentDate, 'dd/MM/yyyy'))}
                {activeTab === 'week' && `${format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'MMM d')} - ${format(endOfWeek(currentDate, { weekStartsOn: 1 }), 'MMM d')}`}
                {activeTab === 'month' && format(currentDate, 'MMMM yyyy')}
              </span>
              <Button variant="outline" size="icon" onClick={() => handleDateNavigation('next')}><ChevronRight className="h-4 w-4" /></Button>
              <Button variant="outline" size="sm" onClick={() => setCurrentDate(new Date())}>Today</Button>
            </div>
          </div>

          {/* ---------------- DAY VIEW ---------------- */}
          <TabsContent value="day" className="mt-4">
            <Card className="shadow-lg">
              <CardHeader><CardTitle>Day View: {format(currentDate, 'dd/MM/yyyy')}</CardTitle></CardHeader>
              <CardContent className="relative h-[600px] overflow-auto">
                <div className="grid grid-cols-[60px_1fr] h-full min-w-[500px]">
                  <div className="border-r">
                    {workingHours.map(hour => (
                      <div key={hour} className="h-[50px] text-right pr-2 text-xs text-muted-foreground border-t -mt-px pt-1">{format(new Date(0).setHours(hour), 'ha')}</div>
                    ))}
                  </div>

                  <div className="relative">
                    {/* hour separators */}
                    {workingHours.map(hour => <div key={hour} className="h-[50px] border-t -mt-px" />)}

                    {/* Current Time Indicator (Red line showing current time, advancing every minute) */}
                    {isToday(currentDate) && (
                      <CurrentTimeIndicator currentTime={currentTime} />
                    )}

                    {/* appointments for this day */}
                    {(() => {
                      const dayKey = format(currentDate, 'yyyy-MM-dd');
                      const arr = appointmentsByDate[dayKey] || [];
                      if (arr.length === 0) return null;

                      const layout = computeColumnsForDay(arr);

                      return arr.map(app => {
                        const color = getDoctorColor(app.doctorId);
                        const bg = hexToRgba(color, 0.12);
                        const border = color;

                        const top = timeToPosition(app.startTime);
                        const height = timeToHeight(app.startTime, app.endTime);

                        const assigned = layout[app.id] ?? { colIndex: 0, totalCols: 1 };
                        const totalCols = Math.max(1, assigned.totalCols);
                        const colIndex = Math.max(0, assigned.colIndex);

                        const widthPercent = 100 / totalCols;
                        const leftPercent = colIndex * widthPercent;
                        const gapPx = 2; // Reduced gap
                        const styleWidth = `calc(${widthPercent}% - ${gapPx}px)`;


                        return (
                          <Tooltip key={app.id}>
                            <TooltipTrigger asChild>
                              <div
                                className={cn('absolute p-2 rounded-md border text-sm shadow-sm overflow-hidden cursor-pointer')}
                                style={{
                                  top: `${top}%`,
                                  height: `${height}%`,
                                  left: `${leftPercent}%`,
                                  width: styleWidth,
                                  background: bg,
                                  borderColor: border,
                                  boxSizing: 'border-box',
                                }}
                                onClick={() => handleEdit(app)}
                              >
                                <p className="font-semibold truncate leading-tight">{app.patientName}</p>
                                <p className="truncate leading-tight text-muted-foreground">{app.doctorName}</p>
                                {app.procedureDetails && app.procedureDetails.length > 0 && (() => {
                                  const pd0 = app.procedureDetails[0];
                                  const steps = reconcileSubProcedures(pd0.subProcedures, pd0.procedureName);
                                  const total = steps.length;
                                  const done = steps.filter(s => s.completed).length;
                                  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                                  return (
                                    <div className="mt-0.5">
                                      <div className="flex justify-between items-center text-[10px] truncate">
                                        <span className="truncate font-medium">{pd0.procedureName}</span>
                                        <span className="shrink-0 font-bold ml-1">{pct}%</span>
                                      </div>
                                      <div className="w-full bg-foreground/15 rounded-full h-1 mt-0.5 overflow-hidden">
                                        <div 
                                          className="bg-primary h-full rounded-full transition-all" 
                                          style={{ width: `${pct}%` }} 
                                        />
                                      </div>
                                    </div>
                                  );
                                })()}
                                <p className="text-[11px] text-muted-foreground mt-0.5">{app.startTime} - {app.endTime}</p>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent className="text-xs max-w-xs">
                              <p><strong>{app.patientName}</strong></p>
                              <p>{app.startTime} – {app.endTime} with {app.doctorName}</p>
                              <p>Status: {app.status}</p>
                              {app.isConsult && <p>Consult at: {app.consultLocation}</p>}
                              {app.procedureDetails && app.procedureDetails.length > 0 && (
                                <div className="mt-1.5 pt-1.5 border-t border-border/40 space-y-1">
                                  {app.procedureDetails.map((pd, i) => {
                                    const steps = reconcileSubProcedures(pd.subProcedures, pd.procedureName);
                                    const total = steps.length;
                                    const done = steps.filter(s => s.completed).length;
                                    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                                    return (
                                      <div key={i} className="space-y-0.5">
                                        <div className="flex justify-between text-2xs font-semibold">
                                          <span>{pd.procedureName}</span>
                                          <span>{done}/{total} ({pct}%)</span>
                                        </div>
                                        <div className="w-full bg-muted rounded-full h-1 overflow-hidden">
                                          <div className="bg-primary h-full" style={{ width: `${pct}%` }} />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </TooltipContent>
                          </Tooltip>
                        );
                      });
                    })()}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ---------------- WEEK VIEW ---------------- */}
          <TabsContent value="week" className="mt-4">
            <Card className="shadow-lg">
              <CardHeader>
                <div className="flex justify-between items-center">
                  <CardTitle>Week View: {format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'MMM d')} - {format(endOfWeek(currentDate, { weekStartsOn: 1 }), 'MMM d, yyyy')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="relative h-[600px] overflow-auto">
                <div className="grid grid-cols-[60px_repeat(7,1fr)] min-w-[1200px]">
                  {/* Time column */}
                  <div className="border-r">
                    <div className="sticky top-0 z-10 bg-muted/50 backdrop-blur-sm h-[29px] border-b" />
                    {workingHours.map(hour => (
                      <div key={hour} className="h-[50px] text-right pr-2 text-xs text-muted-foreground border-t -mt-px pt-1">{format(new Date(0).setHours(hour), 'ha')}</div>
                    ))}
                  </div>

                  {/* Day columns */}
                  {weekDays.map(day => {
                    const dayKey = format(day, 'yyyy-MM-dd');
                    const arr = appointmentsByDate[dayKey] || [];
                    const layout = computeColumnsForDay(arr);

                    return (
                      <div key={day.toString()} className="relative border-r last:border-r-0">
                        <h3 className={cn("sticky top-0 z-10 bg-muted/50 backdrop-blur-sm text-center font-semibold text-sm py-1 border-b", isToday(day) && "text-primary bg-primary/10")}>{format(day, 'EEE d')}</h3>
                        <div className="relative h-full">
                          {workingHours.map(hour => <div key={hour} className="h-[50px] border-t -mt-px" />)}

                          {/* Current Time Indicator for Today in Week View */}
                          {isToday(day) && (
                            <CurrentTimeIndicator currentTime={currentTime} />
                          )}

                          {(arr || []).map(app => {
                            const color = getDoctorColor(app.doctorId);
                            const bg = hexToRgba(color, 0.12);
                            const border = color;

                            const top = timeToPosition(app.startTime);
                            const height = timeToHeight(app.startTime, app.endTime);

                            const assigned = layout[app.id] ?? { colIndex: 0, totalCols: 1 };
                            const totalCols = Math.max(1, assigned.totalCols);
                            const colIndex = Math.max(0, assigned.colIndex);

                            const widthPercent = 100 / totalCols;
                            const leftPercent = colIndex * widthPercent;
                            const gapPx = 2; // Reduced gap
                            const styleWidth = `calc(${widthPercent}% - ${gapPx}px)`;

                            return (
                              <Tooltip key={app.id}>
                                <TooltipTrigger asChild>
                                  <div
                                    className={cn('absolute p-1 rounded border text-[10px] shadow-sm overflow-hidden cursor-pointer')}
                                    style={{
                                      top: `${top}%`,
                                      height: `${height}%`,
                                      left: `${leftPercent}%`,
                                      width: styleWidth,
                                      background: bg,
                                      borderColor: border,
                                      boxSizing: 'border-box',
                                    }}
                                    onClick={() => handleEdit(app)}
                                  >
                                    <p className="font-bold truncate leading-tight">{app.patientName}</p>
                                    <p className="truncate leading-tight text-muted-foreground">{app.doctorName}</p>
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent className="text-xs max-w-xs">
                                  <p><strong>{app.patientName}</strong></p>
                                  <p>{app.startTime} – {app.endTime} with {app.doctorName}</p>
                                  <p>Status: {app.status}</p>
                                  {app.isConsult && <p>Consult at: {app.consultLocation}</p>}
                                  {app.procedureDetails && app.procedureDetails.length > 0 && (
                                    <div className="mt-1.5 pt-1.5 border-t border-border/40 space-y-1">
                                      {app.procedureDetails.map((pd, i) => {
                                        const steps = reconcileSubProcedures(pd.subProcedures, pd.procedureName);
                                        const total = steps.length;
                                        const done = steps.filter(s => s.completed).length;
                                        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                                        return (
                                          <div key={i} className="space-y-0.5">
                                            <div className="flex justify-between text-2xs font-semibold">
                                              <span>{pd.procedureName}</span>
                                              <span>{done}/{total} ({pct}%)</span>
                                            </div>
                                            <div className="w-full bg-muted rounded-full h-1 overflow-hidden">
                                              <div className="bg-primary h-full" style={{ width: `${pct}%` }} />
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </TooltipContent>
                              </Tooltip>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ---------------- MONTH VIEW (unchanged) ---------------- */}
          <TabsContent value="month" className="mt-4">
            <Card className="shadow-lg">
              <CardHeader><CardTitle className="flex items-center"><CalendarIcon className="mr-2 h-5 w-5" /> Calendar Overview</CardTitle></CardHeader>
              <CardContent className="flex justify-center">
                <Calendar
                  mode="single"
                  selected={currentDate}
                  onSelect={(day) => day && setCurrentDate(day)}
                  className="p-0"
                  components={{ DayContent: DayWithAppointments }}
                  month={currentDate}
                  onMonthChange={setCurrentDate}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <AppointmentList appointments={visibleAppointments} title={listTitle} searchQuery={searchQuery} onSearchChange={setSearchQuery} onEdit={handleEdit} onDelete={setAppointmentToDelete} procedures={procedures} />

        <AlertDialog open={appointmentToDelete !== null} onOpenChange={(open) => { if (!open) setAppointmentToDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeaderCustom>
              <AlertDialogTitleCustom>Are you sure you want to cancel/delete this appointment?</AlertDialogTitleCustom>
              <div className="text-sm text-muted-foreground">
                This will permanently delete the appointment for <strong>{appointmentToDelete?.patientName}</strong> scheduled with <strong>{appointmentToDelete?.doctorName}</strong> on {appointmentToDelete?.date} at {appointmentToDelete?.startTime}.
              </div>
            </AlertDialogHeaderCustom>
            <AlertDialogFooterCustom>
              <AlertDialogCancel onClick={() => setAppointmentToDelete(null)}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
            </AlertDialogFooterCustom>
          </AlertDialogContent>
        </AlertDialog>

      </div>
    </TooltipProvider>
  );
}
