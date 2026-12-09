import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Car, Check, FileImage, Loader2, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { createNode, getFieldNumber, getFieldValue, getNodes, getTitle, type GenesisNode } from '@/lib/genesis-data';
import { cn } from '@/lib/utils';
import { runFlow } from '@/lib/genesis-flows';
import { PROJECTS, FLOWS } from '@/config';

type JobDetails = {
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  vehicle_year: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_trim: string;
  vehicle_vin: string;
  vehicle_license_plate: string;
  vehicle_color: string;
  job_title: string;
  job_description: string;
  preferred_date: string;
};

type VehicleMatch = { rows: GenesisNode[]; kind: 'VIN' | 'license plate' | 'year, make and model' | null };

const EMPTY_DETAILS: JobDetails = {
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  vehicle_year: '',
  vehicle_make: '',
  vehicle_model: '',
  vehicle_trim: '',
  vehicle_vin: '',
  vehicle_license_plate: '',
  vehicle_color: '',
  job_title: '',
  job_description: '',
  preferred_date: '',
};

const MAX_SCREENSHOT_BYTES = 10_000_000;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function normalizedText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizedVin(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

function normalizedPlate(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

function findVehicleMatches(rows: GenesisNode[], details: JobDetails): VehicleMatch {
  const vin = normalizedVin(details.vehicle_vin);
  if (vin) {
    const matches = rows.filter((row) => normalizedVin(getFieldValue(row, 'VIN') ?? '') === vin);
    if (matches.length) return { rows: matches, kind: 'VIN' };
  }

  const plate = normalizedPlate(details.vehicle_license_plate);
  if (plate) {
    const matches = rows.filter((row) => normalizedPlate(getFieldValue(row, 'License Plate') ?? '') === plate);
    if (matches.length) return { rows: matches, kind: 'license plate' };
  }

  const year = Number(details.vehicle_year);
  const make = normalizedText(details.vehicle_make);
  const model = normalizedText(details.vehicle_model);
  if (Number.isFinite(year) && year > 0 && make && model) {
    const matches = rows.filter((row) =>
      getFieldNumber(row, 'Year') === year
      && normalizedText(getFieldValue(row, 'Make') ?? '') === make
      && normalizedText(getFieldValue(row, 'Model') ?? '') === model,
    );
    if (matches.length) return { rows: matches, kind: 'year, make and model' };
  }

  return { rows: [], kind: null };
}

function vehicleTitle(details: JobDetails): string {
  const parts = [details.vehicle_year, details.vehicle_make, details.vehicle_model, details.vehicle_trim]
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length) return parts.join(' ');
  const identifier = details.vehicle_license_plate.trim() || details.vehicle_vin.trim();
  return identifier ? `Vehicle ${identifier}` : '';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'That did not save. Your details are still here, so please try again.';
}

function findCustomerMatch(rows: GenesisNode[], details: JobDetails): GenesisNode | undefined {
  const email = normalizedText(details.customer_email);
  if (email) {
    const match = rows.find((row) => normalizedText(getFieldValue(row, 'Email') ?? '') === email);
    if (match) return match;
  }

  const phone = details.customer_phone.replace(/\D/g, '');
  if (phone) {
    const match = rows.find((row) => (getFieldValue(row, 'Phone') ?? '').replace(/\D/g, '') === phone);
    if (match) return match;
  }

  const name = normalizedText(details.customer_name);
  return name ? rows.find((row) => normalizedText(getTitle(row, 'Name', 'Title') ?? '') === name) : undefined;
}

function isScreenshot(file: File): boolean {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return IMAGE_TYPES.has(file.type) || ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif'].includes(extension ?? '');
}

export default function NewJob() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<GenesisNode[]>([]);
  const [customers, setCustomers] = useState<GenesisNode[]>([]);
  const [referencesLoading, setReferencesLoading] = useState(true);
  const [referencesError, setReferencesError] = useState('');
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [details, setDetails] = useState<JobDetails>(EMPTY_DETAILS);
  const [extracted, setExtracted] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [vehicleChoice, setVehicleChoice] = useState('new');
  const [vehicleChoiceExplicit, setVehicleChoiceExplicit] = useState(false);
  const [createdVehicleTitle, setCreatedVehicleTitle] = useState('');
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [matchKind, setMatchKind] = useState<VehicleMatch['kind']>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [savedWithoutAllFields, setSavedWithoutAllFields] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');

  const loadReferenceData = useCallback(async () => {
    setReferencesLoading(true);
    setReferencesError('');
    try {
      const [vehicleRows, customerRows] = await Promise.all([
        getNodes(PROJECTS.vehicles),
        getNodes(PROJECTS.customers).catch(() => [] as GenesisNode[]),
      ]);
      setVehicles(vehicleRows);
      setCustomers(customerRows);
    } catch (loadError) {
      setReferencesError(errorText(loadError));
    } finally {
      setReferencesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    if (!screenshot || !IMAGE_TYPES.has(screenshot.type)) {
      setPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(screenshot);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [screenshot]);

  const customerMatch = useMemo(() => findCustomerMatch(customers, details), [customers, details]);
  const vehicleMatches = useMemo(() => findVehicleMatches(vehicles, details), [vehicles, details]);
  const searchedVehicles = useMemo(() => {
    const query = normalizedText(vehicleSearch);
    if (!query) return [];
    return vehicles.filter((row) => {
      const searchable = [
        getTitle(row, 'Name', 'Title'),
        getFieldValue(row, 'Make'),
        getFieldValue(row, 'Model'),
        getFieldValue(row, 'Year'),
        getFieldValue(row, 'VIN'),
        getFieldValue(row, 'License Plate'),
      ].filter(Boolean).join(' ');
      return normalizedText(searchable).includes(query);
    }).slice(0, 6);
  }, [vehicleSearch, vehicles]);

  const offeredVehicles = useMemo(() => {
    const combined = [...vehicleMatches.rows, ...searchedVehicles];
    return combined.filter((row, index) => combined.findIndex((candidate) => candidate.id === row.id) === index);
  }, [searchedVehicles, vehicleMatches.rows]);

  const applyVehicleChoice = (next: JobDetails, rows = vehicles) => {
    const match = findVehicleMatches(rows, next);
    setMatchKind(match.kind);
    setVehicleChoice(match.rows.length === 1 ? match.rows[0].id : match.rows.length > 1 ? '' : 'new');
    setVehicleChoiceExplicit(false);
  };

  const updateDetail = (key: keyof JobDetails, value: string) => {
    const next = { ...details, [key]: value };
    setDetails(next);
    setError('');
    if (['vehicle_year', 'vehicle_make', 'vehicle_model', 'vehicle_vin', 'vehicle_license_plate'].includes(key)) {
      applyVehicleChoice(next);
    }
  };

  const extractScreenshot = async (file: File) => {
    if (!isScreenshot(file)) {
      setScreenshot(null);
      setError('Choose a PNG, JPG, WebP, or HEIC screenshot.');
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setScreenshot(null);
      setError('Screenshots must be 10 MB or smaller. Choose a smaller image.');
      return;
    }

    setScreenshot(file);
    setScreenshotUrl('');
    setDetails(EMPTY_DETAILS);
    setExtracted(false);
    setSavedWithoutAllFields(false);
    setVehicleChoice('new');
    setVehicleChoiceExplicit(false);
    setCreatedVehicleTitle('');
    setVehicleSearch('');
    setMatchKind(null);
    setError('');
    setExtracting(true);

    try {
      const { output } = await runFlow(FLOWS.readClientMessageScreenshot, { screenshot: file });
      if (!output) throw new Error('The screenshot reader did not return details. Please try another image.');

      const next: JobDetails = {
        customer_name: output.customer_name ?? '',
        customer_phone: output.customer_phone ?? '',
        customer_email: output.customer_email ?? '',
        vehicle_year: output.vehicle_year ?? '',
        vehicle_make: output.vehicle_make ?? '',
        vehicle_model: output.vehicle_model ?? '',
        vehicle_trim: output.vehicle_trim ?? '',
        vehicle_vin: output.vehicle_vin ?? '',
        vehicle_license_plate: output.vehicle_license_plate ?? '',
        vehicle_color: output.vehicle_color ?? '',
        job_title: output.job_title ?? '',
        job_description: output.job_description ?? '',
        preferred_date: output.preferred_date ?? '',
      };
      const fileUrl = output.screenshot_url ?? '';
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(fileUrl, window.location.origin);
      } catch {
        throw new Error('The screenshot was read, but its saved file link was missing. Please upload it again.');
      }
      const isAllowedMediaUrl =
        parsedUrl.origin === window.location.origin && parsedUrl.pathname.startsWith('/api/media/');
      if (!isAllowedMediaUrl) {
        throw new Error('The screenshot reader returned an unexpected file link. Please upload it again.');
      }

      setDetails(next);
      setScreenshotUrl(fileUrl);
      setExtracted(true);
      applyVehicleChoice(next);
    } catch (extractError) {
      setError(errorText(extractError));
    } finally {
      setExtracting(false);
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void extractScreenshot(file);
  };

  const submitJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!screenshot || !screenshotUrl || !extracted) {
      setError('Upload and read a client screenshot before saving the work order.');
      return;
    }
    if (!details.customer_name.trim()) {
      setError('Add the customer name from the message before saving.');
      return;
    }
    if (!details.job_description.trim()) {
      setError('Add the requested work before saving.');
      return;
    }
    if (!vehicleChoice) {
      setError('Choose one of the matching vehicles or choose to add a new vehicle.');
      return;
    }
    if (referencesLoading || referencesError) {
      setError('Load the vehicle list before saving so this job is linked to the right vehicle.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const freshVehicles = await getNodes(PROJECTS.vehicles);
      setVehicles(freshVehicles);
      let selectedVehicle = vehicleChoice === 'new'
        ? undefined
        : freshVehicles.find((row) => row.id === vehicleChoice);
      let selectedVehicleTitle = selectedVehicle ? getTitle(selectedVehicle, 'Name', 'Title') ?? '' : '';

      if (vehicleChoice !== 'new' && !selectedVehicle) {
        if (createdVehicleTitle) {
          selectedVehicleTitle = createdVehicleTitle;
        } else {
          const refreshedMatch = findVehicleMatches(freshVehicles, details);
          if (refreshedMatch.rows.length === 1) {
            selectedVehicle = refreshedMatch.rows[0];
            selectedVehicleTitle = getTitle(selectedVehicle, 'Name', 'Title') ?? '';
            setVehicleChoice(selectedVehicle.id);
          } else {
            setVehicleChoice(refreshedMatch.rows.length ? '' : 'new');
            setMatchKind(refreshedMatch.kind);
            throw new Error('The vehicle list changed while you were reviewing. Check the match again, then save.');
          }
        }
      }

      if (vehicleChoice === 'new') {
        const latestMatches = findVehicleMatches(freshVehicles, details);
        const hasUniqueIdentity = latestMatches.kind === 'VIN' || latestMatches.kind === 'license plate';
        if (latestMatches.rows.length && (hasUniqueIdentity || !vehicleChoiceExplicit)) {
          setMatchKind(latestMatches.kind);
          setVehicleChoice(latestMatches.rows.length === 1 ? latestMatches.rows[0].id : '');
          setVehicleChoiceExplicit(false);
          throw new Error('A matching vehicle is already in your list. Review the match before saving.');
        }

        selectedVehicleTitle = vehicleTitle(details);
        if (!selectedVehicleTitle) {
          throw new Error('Add the vehicle make and model, or a VIN or license plate, before creating its record.');
        }
        const year = details.vehicle_year.trim() ? Number(details.vehicle_year) : null;
        if (year != null && (!Number.isInteger(year) || year < 1886 || year > new Date().getFullYear() + 1)) {
          throw new Error('Check the vehicle year. Enter a four-digit model year.');
        }

        if (createdVehicleTitle !== selectedVehicleTitle) {
          const vehicleFields: Record<string, string | number> = { '/text': selectedVehicleTitle };
          if (details.vehicle_make.trim()) vehicleFields.Make = details.vehicle_make.trim();
          if (details.vehicle_model.trim()) vehicleFields.Model = details.vehicle_model.trim();
          if (year != null) vehicleFields.Year = year;
          if (details.vehicle_vin.trim()) vehicleFields.VIN = details.vehicle_vin.trim();
          if (details.vehicle_license_plate.trim()) vehicleFields['License Plate'] = details.vehicle_license_plate.trim();
          if (details.vehicle_color.trim()) vehicleFields.Color = details.vehicle_color.trim();
          if (details.customer_name.trim()) vehicleFields.Customer = details.customer_name.trim();

          const vehicleWrite = await createNode(PROJECTS.vehicles, vehicleFields);
          setCreatedVehicleTitle(selectedVehicleTitle);
          setVehicleChoice(vehicleWrite.id ?? 'new');
          setVehicleChoiceExplicit(false);
          if (vehicleWrite.ignoredKeys.length) {
            await loadReferenceData();
            throw new Error('The vehicle record was added, but some details were not accepted. Review the refreshed vehicle list before continuing.');
          }
          selectedVehicle = {
            id: vehicleWrite.id ?? 'created-vehicle',
            parentId: null,
            content: selectedVehicleTitle,
            fieldValues: { VIN: details.vehicle_vin.trim() },
          };
          if (vehicleWrite.id) {
            setVehicles((current) => current.some((row) => row.id === vehicleWrite.id) ? current : [...current, selectedVehicle!]);
          }
        } else {
          selectedVehicle = freshVehicles.find((row) => getTitle(row, 'Name', 'Title') === selectedVehicleTitle);
        }
      }

      if (!selectedVehicleTitle) {
        throw new Error('Choose a vehicle with a saved name, or add a new vehicle first.');
      }

      const selectedVin = details.vehicle_vin.trim() || (selectedVehicle ? getFieldValue(selectedVehicle, 'VIN') : '') || '';
      const description = [
        details.job_description.trim(),
        details.customer_email.trim() ? `Customer email: ${details.customer_email.trim()}` : '',
        details.preferred_date.trim() ? `Requested timing: ${details.preferred_date.trim()}` : '',
      ].filter(Boolean).join('\n');
      const customerValue = details.customer_phone.trim()
        ? `${details.customer_name.trim()} (${details.customer_phone.trim()})`
        : details.customer_name.trim();
      const attachment = {
        name: screenshot.name,
        url: screenshotUrl,
        mimeType: screenshot.type || 'image/*',
        size: screenshot.size,
      };
      const orderTitle = [details.job_title.trim(), selectedVehicleTitle, details.customer_name.trim()].filter(Boolean).join(' - ');
      const orderFields: Record<string, string> = {
        '/text': orderTitle,
        Customer: customerValue,
        Vehicle: selectedVehicleTitle,
        Status: 'quote_requested',
        Description: description,
        Attachments: JSON.stringify([attachment]),
      };
      if (selectedVin) orderFields.VIN = selectedVin;

      const orderWrite = await createNode(PROJECTS.workOrders, orderFields);
      if (orderWrite.ignoredKeys.length) {
        setSavedWithoutAllFields(true);
        setError('The work order was saved, but some fields were not accepted. It is in Work Orders; do not submit again, to avoid creating a duplicate.');
        return;
      }

      toast.success('Work order added and linked to its vehicle.');
      navigate('/work-orders');
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setScreenshot(null);
    setScreenshotUrl('');
    setDetails(EMPTY_DETAILS);
    setExtracted(false);
    setVehicleChoice('new');
    setVehicleChoiceExplicit(false);
    setCreatedVehicleTitle('');
    setVehicleSearch('');
    setMatchKind(null);
    setError('');
    setSavedWithoutAllFields(false);
  };

  const setNewVehicle = () => {
    setVehicleChoice('new');
    setVehicleChoiceExplicit(true);
    setError('');
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 pb-10">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-sm font-medium text-primary">
          <Sparkles className="h-4 w-4" />
          <span>From message to work order</span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Create a job from a screenshot</h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
          Upload a client message. We’ll pull out the details, help match the vehicle, and let you check everything before saving.
        </p>
      </header>

      <section className="rounded-2xl border border-border/70 bg-card/80 p-4 shadow-sm backdrop-blur-sm sm:p-6">
        <div className="mb-4 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileImage className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h2 className="font-semibold">1. Add the client’s message</h2>
            <p className="mt-1 text-sm text-muted-foreground">PNG, JPG, WebP, or HEIC, up to 10 MB. The screenshot will be attached to the work order.</p>
          </div>
        </div>

        <label htmlFor="client-message-screenshot" className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 bg-background/70 px-4 py-5 text-center transition-colors hover:border-primary hover:bg-primary/5 focus-within:ring-2 focus-within:ring-ring">
          <Upload className="h-5 w-5 text-primary" />
          <span className="text-sm font-medium">{screenshot ? 'Choose a different screenshot' : 'Choose a screenshot from your device'}</span>
          <span className="max-w-full truncate text-xs text-muted-foreground">{screenshot?.name ?? 'Tap to browse your photos or files'}</span>
          <input id="client-message-screenshot" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp,.heic,.heif" onChange={onFileChange} aria-describedby="screenshot-help" disabled={extracting} />
        </label>
        <p id="screenshot-help" className="mt-2 text-xs text-muted-foreground">The message is read once, then you can correct anything before it becomes a record.</p>

        {previewUrl && (
          <div className="mt-4 flex items-center gap-4 rounded-xl border border-border/60 bg-background/60 p-3">
            <img src={previewUrl} alt="Preview of the uploaded client message" className="h-20 w-20 rounded-lg border border-border/60 object-cover" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{screenshot?.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{(screenshot!.size / 1024 / 1024).toFixed(1)} MB</p>
            </div>
          </div>
        )}

        {extracting && (
          <div role="status" className="mt-4 flex items-center gap-3 rounded-xl bg-primary/5 p-4 text-sm text-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" />
            Reading the message and finding vehicle details…
          </div>
        )}
      </section>

      {error && !extracted && !referencesError && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p>{error}</p>
            {screenshot && !extracting && <button type="button" onClick={() => void extractScreenshot(screenshot)} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium text-primary hover:bg-primary/10"><RefreshCw className="h-4 w-4" />Try reading again</button>}
          </div>
        </div>
      )}

      {extracted && (
        <form onSubmit={submitJob} className="space-y-5">
          <section className="rounded-2xl border border-border/70 bg-card/80 p-4 shadow-sm backdrop-blur-sm sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Check className="h-5 w-5" /></span>
              <div>
                <h2 className="font-semibold">2. Review the details</h2>
                <p className="mt-1 text-sm text-muted-foreground">Nothing is added until you save the work order.</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">
                Customer name <span className="text-destructive">*</span>
                <input autoComplete="name" value={details.customer_name} onChange={(event) => updateDetail('customer_name', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" required />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Phone
                <input type="tel" autoComplete="tel" value={details.customer_phone} onChange={(event) => updateDetail('customer_phone', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                Email
                <input type="email" autoComplete="email" value={details.customer_email} onChange={(event) => updateDetail('customer_email', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
            </div>

            {customerMatch && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Possible existing customer: <strong className="text-foreground">{getTitle(customerMatch, 'Name', 'Title')}</strong></span>
                <button type="button" onClick={() => updateDetail('customer_name', getTitle(customerMatch, 'Name', 'Title') ?? details.customer_name)} className="min-h-11 rounded-md px-3 font-medium text-primary hover:bg-primary/10">Use this name</button>
              </div>
            )}

            <div className="my-5 border-t border-border/70" />
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Car className="h-4 w-4 text-primary" /> Vehicle details</div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-sm font-medium">
                Year
                <input type="number" inputMode="numeric" min="1886" max={new Date().getFullYear() + 1} value={details.vehicle_year} onChange={(event) => updateDetail('vehicle_year', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Make
                <input autoComplete="off" value={details.vehicle_make} onChange={(event) => updateDetail('vehicle_make', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Model
                <input autoComplete="off" value={details.vehicle_model} onChange={(event) => updateDetail('vehicle_model', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Trim
                <input autoComplete="off" value={details.vehicle_trim} onChange={(event) => updateDetail('vehicle_trim', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                VIN
                <input autoComplete="off" value={details.vehicle_vin} onChange={(event) => updateDetail('vehicle_vin', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                License plate
                <input autoComplete="off" value={details.vehicle_license_plate} onChange={(event) => updateDetail('vehicle_license_plate', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2 lg:col-span-3">
                Color
                <input autoComplete="off" value={details.vehicle_color} onChange={(event) => updateDetail('vehicle_color', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
            </div>

            <div className="my-5 border-t border-border/70" />
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">
                Job title
                <input value={details.job_title} onChange={(event) => updateDetail('job_title', event.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Requested timing
                <input value={details.preferred_date} onChange={(event) => updateDetail('preferred_date', event.target.value)} placeholder="If the message mentions a date" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                Requested work <span className="text-destructive">*</span>
                <textarea rows={4} value={details.job_description} onChange={(event) => updateDetail('job_description', event.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal leading-6 shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" required />
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-border/70 bg-card/80 p-4 shadow-sm backdrop-blur-sm sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Car className="h-5 w-5" /></span>
              <div>
                <h2 className="font-semibold">3. Match or add the vehicle</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {vehicleMatches.rows.length
                    ? `Found ${vehicleMatches.rows.length} possible match${vehicleMatches.rows.length === 1 ? '' : 'es'} by ${matchKind ?? vehicleMatches.kind ?? 'vehicle details'}.`
                    : 'No reliable match yet. Search your vehicles or create a new vehicle record.'}
                </p>
              </div>
            </div>

            {referencesLoading ? (
              <div role="status" className="animate-pulse space-y-2 rounded-xl bg-muted/50 p-4 motion-reduce:animate-none"><div className="h-4 w-40 rounded bg-muted" /><div className="h-3 w-64 max-w-full rounded bg-muted" /><span className="sr-only">Loading vehicles</span></div>
            ) : referencesError ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
                <p>{referencesError}</p>
                <button type="button" onClick={() => void loadReferenceData()} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium text-primary hover:bg-primary/10"><RefreshCw className="h-4 w-4" />Reload vehicles</button>
              </div>
            ) : (
              <>
                <label className="mb-3 block space-y-1.5 text-sm font-medium">
                  Search the vehicle list
                  <input value={vehicleSearch} onChange={(event) => setVehicleSearch(event.target.value)} placeholder="Search make, model, VIN, or plate" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
                </label>
                {offeredVehicles.length > 0 && (
                  <div className="mb-3 grid gap-2 sm:grid-cols-2">
                    {offeredVehicles.map((row) => {
                      const title = getTitle(row, 'Name', 'Title') ?? 'Vehicle';
                      const isSelected = vehicleChoice === row.id;
                      const metadata = [getFieldValue(row, 'VIN'), getFieldValue(row, 'License Plate') ? `Plate ${getFieldValue(row, 'License Plate')}` : ''].filter(Boolean).join(' · ');
                      return (
                        <button key={row.id} type="button" aria-pressed={isSelected} onClick={() => { setVehicleChoice(row.id); setVehicleChoiceExplicit(true); setError(''); }} className={cn('min-h-14 rounded-xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', isSelected ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-border/70 bg-background/60 hover:border-primary/50')}>
                          <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block truncate text-sm font-medium">{title}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{metadata || 'Vehicle record'}</span></span>{isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {vehicleSearch && offeredVehicles.length === 0 && <p className="mb-3 rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">No vehicles match that search.</p>}
                <button type="button" aria-pressed={vehicleChoice === 'new'} onClick={setNewVehicle} className={cn('flex min-h-14 w-full items-center gap-3 rounded-xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', vehicleChoice === 'new' ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-border/70 bg-background/60 hover:border-primary/50')}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Car className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium">Create a new vehicle</span><span className="block text-xs text-muted-foreground">Use the reviewed details above</span></span>
                  {vehicleChoice === 'new' && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              </>
            )}
          </section>

          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1"><p>{error}</p>{savedWithoutAllFields && <button type="button" onClick={() => navigate('/work-orders')} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium text-primary hover:bg-primary/10">View Work Orders <ArrowRight className="h-4 w-4" /></button>}</div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button type="button" onClick={resetForm} disabled={submitting || savedWithoutAllFields || Boolean(createdVehicleTitle)} className="min-h-11 rounded-lg border border-border bg-background px-4 text-sm font-medium transition hover:bg-muted disabled:opacity-50">Start over</button>
            <button type="submit" disabled={submitting || extracting || referencesLoading || Boolean(referencesError) || savedWithoutAllFields || !vehicleChoice} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> Saving job…</> : <>Add work order <ArrowRight className="h-4 w-4" /></>}
            </button>
          </div>
        </form>
      )}

      {!extracted && !extracting && !referencesLoading && (
        <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-card/60 p-4 text-sm text-muted-foreground">
          <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>After the message is read, you’ll be able to edit the customer, vehicle, and requested work before saving.</p>
        </div>
      )}

      {referencesError && !extracted && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p>Could not load your vehicle list. You can retry before reading a screenshot.</p>
          <button type="button" onClick={() => void loadReferenceData()} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium text-primary hover:bg-primary/10"><RefreshCw className="h-4 w-4" />Try again</button>
        </div>
      )}
    </div>
  );
}
