import type { Slot } from './bookingService';

export type BookingStep = 'SELECT_SLOT' | 'PATIENT_DETAILS' | 'SUMMARY';

export interface PatientDetails {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  gender: string;
}

export interface BookingState {
  step: BookingStep;
  serviceId: string | null;
  serviceName: string;
  basePrice: number | null;
  isOnline: boolean;
  slot: Slot | null;
  patientDetails: PatientDetails;
  isSubmitting: boolean;
  submitError: string | null;
  submitSuccess: boolean;
}

export type BookingAction =
  | { type: 'SET_SERVICE_CONTEXT'; payload: { serviceId: string; serviceName: string; basePrice?: number | null } }
  | { type: 'SET_BASE_PRICE'; payload: number | null }
  | { type: 'TOGGLE_ONLINE'; payload: boolean }
  | { type: 'SELECT_SLOT'; payload: Slot }
  | { type: 'SET_DETAILS'; payload: Partial<PatientDetails> }
  | { type: 'NEXT_STEP' }
  | { type: 'PREV_STEP' }
  | { type: 'GO_TO_STEP'; payload: { step: BookingStep; error?: string | null; clearSlot?: boolean } }
  | { type: 'SUBMIT_START' }
  | { type: 'SUBMIT_SUCCESS' }
  | { type: 'SUBMIT_ERROR'; payload: string }
  | { type: 'RESET' };

export const initialBookingState: BookingState = {
  step: 'SELECT_SLOT',
  serviceId: null,
  serviceName: '',
  basePrice: null,
  isOnline: false, // Default to Walk-in
  slot: null,
  patientDetails: {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    gender: '',
  },
  isSubmitting: false,
  submitError: null,
  submitSuccess: false,
};

export function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case 'SET_SERVICE_CONTEXT':
      return {
        ...state,
        serviceId: action.payload.serviceId,
        serviceName: action.payload.serviceName,
        basePrice: action.payload.basePrice ?? state.basePrice,
      };
    case 'SET_BASE_PRICE':
      return { ...state, basePrice: action.payload };
    case 'TOGGLE_ONLINE':
      return { ...state, isOnline: action.payload, slot: null };
    case 'SELECT_SLOT':
      return { ...state, slot: action.payload, step: 'PATIENT_DETAILS', submitError: null };
    case 'SET_DETAILS':
      return { ...state, patientDetails: { ...state.patientDetails, ...action.payload } };
    case 'NEXT_STEP': {
      let nextStep = state.step;
      if (state.step === 'SELECT_SLOT') nextStep = 'PATIENT_DETAILS';
      else if (state.step === 'PATIENT_DETAILS') nextStep = 'SUMMARY';
      return { ...state, step: nextStep, submitError: null };
    }
    case 'PREV_STEP': {
      let prevStep = state.step;
      if (state.step === 'SUMMARY') prevStep = 'PATIENT_DETAILS';
      else if (state.step === 'PATIENT_DETAILS') prevStep = 'SELECT_SLOT';
      return { ...state, step: prevStep, submitError: null };
    }
    case 'GO_TO_STEP':
      return {
        ...state,
        step: action.payload.step,
        slot: action.payload.clearSlot ? null : state.slot,
        isSubmitting: false,
        submitError: action.payload.error ?? null,
      };
    case 'SUBMIT_START':
      return { ...state, isSubmitting: true, submitError: null };
    case 'SUBMIT_SUCCESS':
      return { ...state, isSubmitting: false, submitSuccess: true };
    case 'SUBMIT_ERROR':
      return { ...state, isSubmitting: false, submitError: action.payload };
    case 'RESET':
      return {
        ...initialBookingState,
        serviceId: state.serviceId,
        serviceName: state.serviceName,
        basePrice: state.basePrice,
      };
    default:
      return state;
  }
}
