export type Profile = { name: string; email: string; phone: string };
export type RequestInput = {
  pickup: string;
  destination: string;
  requestedDate: string;
  property: string;
  size: string;
  items: string;
  access: string;
  notes: string;
};
export type MoveRequest = RequestInput & {
  id: string;
  referenceNumber?: number;
  customerId: string;
  pickupAddress?: import("../requests/address").Address;
  destinationAddress?: import("../requests/address").Address;
  revision?: number;
  requestStatus?: "pending" | "cancelled";
  preferredWindow?: string | null;
};
export type Estimate = {
  id: string;
  requestId: string;
  version?: number;
  isCurrent?: boolean;
  revision: number;
  status: "draft" | "awaiting" | "accepted" | "declined";
  lines: { label: string; amountCents: number }[];
  inclusions: string[];
  exclusions: string[];
  terms: string;
  declineReason?: string | null;
  declineNote?: string | null;
  proposal?: { date: string; arrivalStart: string; arrivalEnd: string } | null;
  /** A proposal existed but its arrival window has ended. */
  proposalExpired?: boolean;
};
export type JobStatus = "scheduled" | "in-progress" | "completed" | "cancelled";
export type Job = {
  id: string;
  requestId: string;
  estimateId: string;
  date: string;
  arrival: string;
  start: string;
  end: string;
  status: JobStatus;
  revision: number;
  arrivalStart: string;
  arrivalEnd: string;
  endDate?: string;
  returnDate?: string | null;
  onTheWay?: boolean;
  photoWaived?: boolean;
  photoWaiverNote?: string | null;
};
export type Availability = {
  day: Day;
  available: boolean;
  start: string;
  end: string;
};
export type History = {
  id: string;
  entity: "request" | "estimate" | "job";
  recordId: string;
  label: string;
  date: string;
  detail: string;
};
export type EstimateInput = Pick<
  Estimate,
  "lines" | "inclusions" | "exclusions" | "terms"
>;
export type ScheduleInput = {
  date: string;
  start: string;
  end: string;
  endDate?: string;
  returnDate?: string;
  arrivalStart: string;
  arrivalEnd: string;
  workerIds: string[];
  truckId: string;
};
export type MoveView = MoveRequest & {
  stage: "requested" | JobStatus;
  jobId?: string;
  appointment?: {
    date: string;
    arrival: string;
    start: string;
    end: string;
    deliveryDate?: string;
  };
  team?: string[];
  crewOnTheWay?: boolean;
  history: History[];
};
export type EstimateView = Estimate & { moveId: string };
export type Day = (typeof import("./schedule").days)[number];
export type WorkerJobView = MoveRequest &
  Job & {
    customer: string;
    workerIds: string[];
    crew: string[];
    truck: string;
    history: History[];
  };
