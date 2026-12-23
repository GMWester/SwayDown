// For phones. YouTube's bar at the bottom without the subscriptions, should YouTube put them there itself.

import { removeSubscriptions } from '../../../core/src/bottom-bar.ts';
import { changeData } from './page-data.ts';

changeData(removeSubscriptions);
