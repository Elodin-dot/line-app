import { registerGlobals } from '@livekit/react-native';
import { registerRootComponent } from 'expo';

import App from './App';

// LiveKit needs the WebRTC globals before any Room is created.
registerGlobals();

registerRootComponent(App);
