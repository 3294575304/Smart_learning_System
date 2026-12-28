export function aggregatePublishedResults(
  rows: {
    attainmentIndex: string | number | null;
    participantCount: number;
    studentIds: string[];
  }[],
): { value: number; participantCount: number };
