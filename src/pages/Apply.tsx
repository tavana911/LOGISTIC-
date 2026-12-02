import { useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft, CheckCircle, FileCheck2, FileText, ImagePlus, LockKeyhole, ShieldCheck, Upload, UserRound } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { jobs } from "../data/jobs";
import { saveApplication } from "../lib/storage";
import { paupemage } from "../lib/supabase";
import emailjs from "@emailjs/browser";

// Initialize EmailJS
emailjs.init("9v5jU6jh75T6V8t59");

const US_STATES = [
  "Alabama","Alaska","Arizona","Arkansas","California","Colorado","Connecticut","Delaware","Florida","Georgia",
  "Hawaii","Idaho","Illinois","Indiana","Iowa","Kansas","Kentucky","Louisiana","Maine","Maryland",
  "Massachusetts","Michigan","Minnesota","Mississippi","Missouri","Montana","Nebraska","Nevada","New Hampshire","New Jersey",
  "New Mexico","New York","North Carolina","North Dakota","Ohio","Oklahoma","Oregon","Pennsylvania","Rhode Island","South Carolina",
  "South Dakota","Tennessee","Texas","Utah","Vermont","Virginia","Washington","West Virginia","Wisconsin","Wyoming"
];

type VerificationFileKey = "resume" | "w2Proof" | "idFront" | "idBack" | "selfie";
type VerificationFile = {
  key: VerificationFileKey;
  label: string;
  description: string;
  accept: string;
  icon: React.ElementType;
  capture?: "user" | "environment";
};

const verificationFiles: VerificationFile[] = [
  { key: "resume", label: "Resume / CV", description: "PDF, DOC, or DOCX", accept: ".pdf,.doc,.docx", icon: FileText },
  { key: "w2Proof", label: "Prior Employment Proof", description: "W-2, paystub, or employment letter", accept: "image/*,.pdf", icon: FileCheck2 },
  { key: "idFront", label: "Driver's License / ID - Front", description: "Clear image of the front side", accept: "image/*", icon: ImagePlus, capture: "environment" },
  { key: "idBack", label: "Driver's License / ID - Back", description: "Clear image of the back side", accept: "image/*", icon: ImagePlus, capture: "environment" },
  { key: "selfie", label: "Verification Selfie Photo", description: "Live camera capture or clear facial photo", accept: "image/*", icon: UserRound, capture: "user" },
];

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const emptyFiles: Record<VerificationFileKey, File | null> = { resume: null, w2Proof: null, idFront: null, idBack: null, selfie: null };

const FileDropzone = ({ config, file, onChange }: { config: VerificationFile; file: File | null; onChange: (file: File | null, error?: string) => void }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const selectFile = (selectedFile?: File) => {
    if (!selectedFile) return;
    const extension = selectedFile.name.toLowerCase().split(".").pop() || "";
    const valid = config.key === "resume"
      ? ["pdf", "doc", "docx"].includes(extension)
      : config.key === "w2Proof" ? selectedFile.type.startsWith("image/") || selectedFile.type === "application/pdf" : selectedFile.type.startsWith("image/");
    if (selectedFile.size > MAX_FILE_SIZE) return onChange(null, "Files must be 10 MB or smaller.");
    if (!valid) return onChange(null, `Unsupported file type for ${config.label}.`);
    onChange(selectedFile);
  };
  const Icon = config.icon;
  return (
    <div onDragOver={event => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={event => { event.preventDefault(); setIsDragging(false); selectFile(event.dataTransfer.files[0]); }} className={`rounded-lg border border-dashed border-slate-700 bg-slate-900 p-4 transition-colors ${isDragging ? "border-blue-400 bg-slate-800" : "hover:border-slate-500"}`}>
      <input ref={inputRef} type="file" accept={config.accept} capture={config.capture} className="sr-only" onChange={event => { selectFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      <button type="button" onClick={() => inputRef.current?.click()} className="flex w-full items-start gap-3 text-left">
        <span className="rounded-md bg-slate-800 p-2 text-blue-300"><Icon className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">{config.label} <span className="text-amber-400">*</span></span>{file ? <span className="mt-1 flex items-center gap-1 text-xs text-emerald-400"><CheckCircle className="h-4 w-4 shrink-0" /><span className="truncate">{file.name}</span></span> : <span className="mt-1 block text-xs text-slate-400">{config.description} · Drop or browse</span>}</span>
        {!file && <Upload className="h-4 w-4 shrink-0 text-slate-500" />}
      </button>
    </div>
  );
};

const Apply = () => {
  const { jobId } = useParams();
  const job = jobs.find(j => j.id === Number(jobId));
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submissionStage, setSubmissionStage] = useState<"idle" | "uploading" | "sending">("idle");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", lastEmployer: "", address: "", city: "", state: "", zip: "", coverLetter: "", startDate: "", salaryExpectations: "", workAuth: "" });
  const [files, setFiles] = useState(emptyFiles);

  const updateForm = (key: keyof typeof form, value: string) => setForm(previous => ({ ...previous, [key]: value }));
  const setFile = (key: VerificationFileKey, file: File | null, fileError?: string) => {
    setFiles(previous => ({ ...previous, [key]: file }));
    setError(fileError || "");
  };

  if (!job) return (
    <div className="min-h-screen flex items-center justify-center mt-20">
      <div className="text-center">
        <h1 className="text-2xl font-heading font-bold mb-4">Job Not Found</h1>
        <Link to="/careers"><Button>Back to Careers</Button></Link>
      </div>
    </div>
  );

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const missingFile = verificationFiles.find(file => !files[file.key]);
    if (missingFile) {
      setError(`Please add your ${missingFile.label.toLowerCase()} before submitting.`);
      return;
    }
    setLoading(true);
    setSubmissionStage("uploading");
    try {
      const applicantFolder = `${Date.now()}-${crypto.randomUUID()}`;
      const uploadedUrls: Partial<Record<VerificationFileKey, string>> = {};
      for (const config of verificationFiles) {
        const file = files[config.key];
        const path = `${applicantFolder}/${config.key}-${file!.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error: uploadError } = await paupemage.storage.from("verification_docs").upload(path, file!, { upsert: false });
        if (uploadError) throw uploadError;
        const { data: signedUrlData, error: signedUrlError } = await paupemage.storage
          .from("verification_docs")
          .createSignedUrl(path, 60 * 60 * 24 * 7);
        if (signedUrlError || !signedUrlData?.signedUrl) throw signedUrlError || new Error("Could not create a document link.");
        uploadedUrls[config.key] = signedUrlData.signedUrl;
      }
      const { error: insertError } = await paupemage.from("job_applications").insert({
        applicant_name: form.fullName, applicant_email: form.email, applicant_phone: form.phone,
        role_applied: job.title, last_employer_name: form.lastEmployer,
        resume_url: uploadedUrls.resume, w2_url: uploadedUrls.w2Proof,
        id_front_url: uploadedUrls.idFront, id_back_url: uploadedUrls.idBack, selfie_url: uploadedUrls.selfie,
      });
      if (insertError) throw insertError;
      setSubmissionStage("sending");
      try {
        await emailjs.send("service_9lbgxts", "template_z7fkqgn", {
          position: job.title, location: job.location, type: job.type, pay_rate: job.payRate,
          name: form.fullName, email: form.email, phone: form.phone, company: form.lastEmployer,
          address: `${form.address}, ${form.city}, ${form.state} ${form.zip}`, start_date: form.startDate,
          salary_expectations: form.salaryExpectations, work_auth: form.workAuth, cover_letter: form.coverLetter,
          resume_link: uploadedUrls.resume, w2_link: uploadedUrls.w2Proof,
          id_front_link: uploadedUrls.idFront, id_back_link: uploadedUrls.idBack, selfie_link: uploadedUrls.selfie,
        });
      } catch (notificationError) {
        console.error("Application notification error:", notificationError);
      }
      saveApplication(job.id, job.title);
      setSubmitted(true);
    } catch (submissionError) {
      console.error("Application submission error:", submissionError);
      setError("We could not submit your application. Please check your files and try again.");
    } finally {
      setLoading(false);
      setSubmissionStage("idle");
    }
  };

  if (submitted) return (
    <div className="min-h-screen flex items-center justify-center mt-20">
      <div className="max-w-lg text-center p-8">
        <div className="w-16 h-16 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-6">
          <svg className="h-8 w-8 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
        </div>
        <h2 className="font-heading font-bold text-2xl mb-4">Application Submitted!</h2>
        <p className="text-muted-foreground mb-6">
          Thank you for your application! We have received your submission for the <strong>{job.title}</strong> position. Our hiring team will review your application and contact you if your qualifications match our needs.
        </p>
        <p className="text-sm text-muted-foreground mb-8">Applications are sent to: recruiter@paupemagelogistics.com</p>
        <div className="flex gap-4 justify-center">
          <Link to="/careers"><Button variant="outline">View More Jobs</Button></Link>
          <Link to="/profile"><Button className="bg-primary">View Profile</Button></Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="mt-16 md:mt-20">
      <section className="bg-primary py-12">
        <div className="container-main">
          <Link to={`/careers/${job.id}`} className="inline-flex items-center gap-1 text-primary-foreground/70 hover:text-primary-foreground text-sm mb-3">
            <ArrowLeft className="h-4 w-4" /> Back to Job Details
          </Link>
          <h1 className="text-2xl md:text-3xl font-heading font-bold text-primary-foreground">Apply: {job.title}</h1>
          <p className="text-primary-foreground/70 text-sm mt-1">{job.location} · {job.type} · {job.payRate}</p>
        </div>
      </section>

      <section className="section-padding">
        <div className="container-main max-w-2xl">
          <form onSubmit={handleSubmit} className="space-y-8">
            <input type="hidden" name="position" value={job.title} />
            <input type="hidden" name="pay_rate" value={job.payRate} />
            <input type="hidden" name="work_type" value={job.type} />

            <fieldset>
              <legend className="font-heading font-bold text-lg mb-4">Personal Information</legend>
              <div className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div><label className="text-sm font-medium mb-1 block">Applicant Full Name *</label><Input required value={form.fullName} onChange={e => updateForm("fullName", e.target.value)} /></div>
                  <div><label className="text-sm font-medium mb-1 block">Target Job Role *</label><Input readOnly value={job.title} className="bg-muted" /></div>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div><label className="text-sm font-medium mb-1 block">Email Address *</label><Input required type="email" value={form.email} onChange={e => updateForm("email", e.target.value)} /></div>
                  <div><label className="text-sm font-medium mb-1 block">Phone Number *</label><Input required value={form.phone} onChange={e => updateForm("phone", e.target.value)} type="tel" /></div>
                </div>
                <div><label className="text-sm font-medium mb-1 block">Name of Last Employer *</label><Input required value={form.lastEmployer} onChange={e => updateForm("lastEmployer", e.target.value)} placeholder="Company or logistics employer name" /></div>
              </div>
            </fieldset>

            <fieldset className="rounded-lg bg-slate-950 p-5 text-slate-100">
              <div className="mb-5 flex items-start gap-3">
                <div className="rounded-md bg-blue-500/10 p-2 text-blue-300"><ShieldCheck className="h-5 w-5" /></div>
                <div><legend className="font-heading font-bold text-lg">Identity & Employment Verification</legend><p className="mt-1 flex items-center gap-1 text-xs text-slate-400"><LockKeyhole className="h-3.5 w-3.5" />256-Bit Encrypted & SSL Secured Verification</p></div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {verificationFiles.map(config => <FileDropzone key={config.key} config={config} file={files[config.key]} onChange={(file, fileError) => setFile(config.key, file, fileError)} />)}
              </div>
              <p className="mt-4 text-xs text-slate-400">Accepted files are limited to 10 MB. Verification documents are stored in a private bucket and reviewed only for hiring purposes.</p>
            </fieldset>

            <fieldset>
              <legend className="font-heading font-bold text-lg mb-4">Address</legend>
              <div className="space-y-4">
                <div><label className="text-sm font-medium mb-1 block">Street Address *</label><Input required value={form.address} onChange={e => updateForm("address", e.target.value)} /></div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div><label className="text-sm font-medium mb-1 block">City *</label><Input required value={form.city} onChange={e => updateForm("city", e.target.value)} /></div>
                  <div>
                    <label className="text-sm font-medium mb-1 block">State *</label>
                    <select required value={form.state} onChange={e => updateForm("state", e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <option value="">Select State</option>
                      {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div><label className="text-sm font-medium mb-1 block">ZIP Code *</label><Input required value={form.zip} onChange={e => updateForm("zip", e.target.value)} pattern="[0-9]{5}" /></div>
                </div>
              </div>
            </fieldset>

            <fieldset>
              <legend className="font-heading font-bold text-lg mb-4">Professional Information</legend>
              <div className="space-y-4">
                <div><label className="text-sm font-medium mb-1 block">Cover Letter</label><Textarea value={form.coverLetter} onChange={e => updateForm("coverLetter", e.target.value)} rows={4} /></div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div><label className="text-sm font-medium mb-1 block">Earliest Start Date *</label><Input required type="date" value={form.startDate} onChange={e => updateForm("startDate", e.target.value)} /></div>
                  <div><label className="text-sm font-medium mb-1 block">Salary Expectations</label><Input value={form.salaryExpectations} onChange={e => updateForm("salaryExpectations", e.target.value)} placeholder="e.g. $30/hour" /></div>
                </div>
                <div>
                  <label className="text-sm font-medium mb-2 block">Are you legally authorized to work in the United States? *</label>
                  <div className="flex gap-6">
                    <label className="flex items-center gap-2"><input type="radio" name="work_auth" value="Yes" checked={form.workAuth === "Yes"} onChange={e => updateForm("workAuth", e.target.value)} required className="accent-primary" />Yes</label>
                    <label className="flex items-center gap-2"><input type="radio" name="work_auth" value="No" checked={form.workAuth === "No"} onChange={e => updateForm("workAuth", e.target.value)} required className="accent-primary" />No</label>
                  </div>
                </div>
              </div>
            </fieldset>

            <div>
              <label className="flex items-start gap-2">
                <input type="checkbox" required className="mt-1 accent-primary" />
                <span className="text-sm">I certify that all information provided is accurate and complete. *</span>
              </label>
            </div>

            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            <Button type="submit" disabled={loading} size="lg" className="w-full bg-accent hover:bg-accent/90 text-accent-foreground font-semibold">
              {submissionStage === "uploading" ? "Uploading secure documents..." : submissionStage === "sending" ? "Sending application..." : "Submit Application"}
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
};

export default Apply;

