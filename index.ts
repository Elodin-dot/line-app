import { registerGlobals } from '@livekit/react-native';
import { registerRootComponent } from 'expo';

import App from './App';
import { registerBackgroundHandlers } from './src/notifications';

// LiveKit needs the WebRTC globals before any Room is created.
registerGlobals();

// Must run before the app starts: these answer push messages while the app is closed.
registerBackgroundHandlers();

registerRootComponent(App);
