'use client';

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { collection, onSnapshot } from "firebase/firestore";
import { useUser, useFirestore } from "@/firebase";
import { ClinicSetupAlert } from "@/components/ClinicSetupAlert";
import { PatientFormDialog } from "@/components/patients/patient-form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertTitle, AlertDescription as ShadAlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Loader2, UserPlus, ServerCrash, Users, Search, Check, ArrowUpDown, ChevronRight } from "lucide-react";
import type { Patient } from "@/types";
import { errorEmitter } from "@/firebase/error-emitter";
import { FirestorePermissionError } from "@/firebase/errors";
import { differenceInYears } from "date-fns";

type PatientSortOption = "date-desc" | "date-asc" | "name-asc" | "name-desc";

const sortLabels: Record<PatientSortOption, string> = {
  "date-desc": "Date Added (Newest)",
  "date-asc": "Date Added (Oldest)",
  "name-asc": "Name (A to Z)",
  "name-desc": "Name (Z to A)",
};

const getPatientTime = (p: Patient): number => {
  if (!p.createdAt) return 0;
  if (typeof (p.createdAt as any).toDate === "function") {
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
  const noClinic = user && !clinicId && !loading && !clinicLoading;

  const [patients, setPatients] = useState<Patient[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("primary");
  const [sortBy, setSortBy] = useState<PatientSortOption>("date-desc");

  useEffect(() => {
    if (!user || !db || !clinicId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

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
          operation: "list",
        });
        errorEmitter.emit("permission-error", permissionError);
        console.error("Firestore Error on patients snapshot:", err);
        setError("Failed to fetch patients. Check permissions.");
        setIsLoading(false);
      }
    );

    return () => {
      unsubscribePatients();
    };
  }, [user, db, clinicId]);

  const filteredPatients = useMemo(() => {
    const isConsultList = activeTab === "consults";
    const list = patients
      .filter((p) => (p.isConsult || false) === isConsultList)
      .filter((p) => {
        if (!searchQuery) return true;
        const query = searchQuery.toLowerCase();
        const fullName = `${p.firstName.toLowerCase()} ${p.lastName.toLowerCase()}`;
        return fullName.includes(query) || (p.contactNumber && p.contactNumber.toLowerCase().includes(query));
      });

    return list.slice().sort((a, b) => {
      if (sortBy === "date-desc") {
        return getPatientTime(b) - getPatientTime(a);
      }
      if (sortBy === "date-asc") {
        return getPatientTime(a) - getPatientTime(b);
      }
      if (sortBy === "name-asc") {
        const nameA = `${a.firstName || ""} ${a.lastName || ""}`.trim().toLowerCase();
        const nameB = `${b.firstName || ""} ${b.lastName || ""}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      }
      if (sortBy === "name-desc") {
        const nameA = `${a.firstName || ""} ${a.lastName || ""}`.trim().toLowerCase();
        const nameB = `${b.firstName || ""} ${b.lastName || ""}`.trim().toLowerCase();
        return nameB.localeCompare(nameA);
      }
      return 0;
    });
  }, [patients, searchQuery, activeTab, sortBy]);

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
      <div className="space-y-3">
        {filteredPatients.map((patient) => (
          <Link
            key={patient.id}
            href={`/patients/${patient.id}`}
            className="block border border-border/80 dark:border-border/60 rounded-xl bg-card shadow-xs overflow-hidden transition-all hover:shadow-md hover:border-primary/40 hover:bg-muted/30 px-3.5 py-3 sm:px-4 sm:py-3.5 group"
          >
            <div className="flex justify-between items-center w-full text-left">
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <Avatar className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 ring-1 ring-border">
                  <AvatarImage src={undefined} />
                  <AvatarFallback className="text-sm font-semibold bg-primary/10 text-primary">
                    {patient.firstName?.[0]}
                    {patient.lastName?.[0]}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm sm:text-base text-foreground truncate group-hover:text-primary transition-colors">
                      {patient.firstName} {patient.lastName}
                    </span>
                    {patient.gender && (
                      <span className="hidden xs:inline-block text-2xs text-muted-foreground px-1.5 py-0.5 rounded bg-muted">
                        {patient.gender}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                    <span className="truncate">{patient.contactNumber || "No phone"}</span>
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
                  <Badge
                    variant="outline"
                    className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-2xs sm:text-xs"
                  >
                    Consult
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-2xs sm:text-xs hidden xs:inline-flex">
                    Primary
                  </Badge>
                )}
                <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </div>
            </div>
          </Link>
        ))}
      </div>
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

    if (noClinic) return <ClinicSetupAlert sectionName="Patients" />;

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
          <Button
            onClick={() => setIsFormOpen(true)}
            disabled={!user || !clinicId}
            className="h-9 sm:h-10 text-xs sm:text-sm px-3 sm:px-4"
          >
            <UserPlus className="mr-1.5 sm:mr-2 h-4 w-4" />
            <span className="sm:hidden">Add Patient</span>
            <span className="hidden sm:inline">Add New Patient</span>
          </Button>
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
              <DropdownMenuItem
                onClick={() => setSortBy("date-desc")}
                className="text-xs flex items-center justify-between cursor-pointer"
              >
                <span>Date Added (Newest first)</span>
                {sortBy === "date-desc" && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setSortBy("date-asc")}
                className="text-xs flex items-center justify-between cursor-pointer"
              >
                <span>Date Added (Oldest first)</span>
                {sortBy === "date-asc" && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setSortBy("name-asc")}
                className="text-xs flex items-center justify-between cursor-pointer"
              >
                <span>Name (A to Z)</span>
                {sortBy === "name-asc" && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setSortBy("name-desc")}
                className="text-xs flex items-center justify-between cursor-pointer"
              >
                <span>Name (Z to A)</span>
                {sortBy === "name-desc" && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Card className="border-0 sm:border shadow-none sm:shadow-sm bg-transparent sm:bg-card">
        <CardContent className="px-0 sm:px-6 pt-1 sm:pt-6">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <div className="flex justify-center no-print">
              <TabsList className="h-9 sm:h-10">
                <TabsTrigger value="primary" className="text-xs sm:text-sm px-3 sm:px-4">
                  Primary Patients
                </TabsTrigger>
                <TabsTrigger value="consults" className="text-xs sm:text-sm px-3 sm:px-4">
                  Consult Patients
                </TabsTrigger>
              </TabsList>
            </div>
            <div className="relative pt-3 sm:pt-4 no-print">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by name or contact number..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 sm:pl-10 h-9 sm:h-10 text-sm"
              />
            </div>
            <TabsContent value="primary" className="mt-3 sm:mt-4">
              {renderContent()}
            </TabsContent>
            <TabsContent value="consults" className="mt-3 sm:mt-4">
              {renderContent()}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <PatientFormDialog open={isFormOpen} onOpenChange={setIsFormOpen} />
    </div>
  );
}
