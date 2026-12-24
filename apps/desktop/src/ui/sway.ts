// How the bar and the panel talk to the app. They may ask for more than the window for downloads does.

import { sway as asked, useAppState as useState, type Answered } from '../../../../packages/window/src/sway.ts';
import type { AppActions, AppState } from '../shared/contract.ts';

export { useOrders, usePicked } from '../../../../packages/window/src/sway.ts';

export const sway = asked as unknown as Answered<AppActions>;
export const useAppState = () => useState<AppState>();
