import { closeContentReport, useContentReportRequest } from '@/entities/message';
import { ReportContentDialog } from './ReportContentDialog';
import { ReportRequestDialog } from './ReportRequestDialog';

export const ContentReportHost = () => {
  const request = useContentReportRequest();
  if (!request) return null;
  if (request.kind === 'request') return <ReportRequestDialog key={`request:${request.requestId}`} request={request} onClose={closeContentReport} />;
  const key = request.kind === 'message' ? `message:${request.messageId}` : `group:${request.chatId}`;
  return <ReportContentDialog key={key} request={request} onClose={closeContentReport} />;
};
