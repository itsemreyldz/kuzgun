// Whose report is it? An engine tells what happened in a page some time after it happened, and by then the page may be
// gone. This is the rule for that, without any type of the engine, the shell or the interface.

/** What every engine can say about a page: which one, and what kind of thing happened. */
export interface PageReport {
  kind: string;
  id?: string;
}

/** True as long as the page has a place: a tab, a pinned app, a board card. */
export type Lives = (id: string) => boolean;

/** Heard whether or not the page is still there: they are about the user, the clipboard or the disk, not about the page. */
const ABOUT_NO_PAGE = new Set(['ghost', 'shortcut', 'swapped', 'refused']);

/** A report of a page that is gone. Nothing may follow from it: no message, no focus, nothing kept under its name. */
export const tooLate = (report: PageReport, lives: Lives): boolean => !ABOUT_NO_PAGE.has(report.kind) && report.id !== undefined && !lives(report.id);
