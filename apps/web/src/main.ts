import { createApp } from 'vue';
import App from './App.vue';
import vuetify from './plugins/vuetify';
import pinia from './plugins/pinia';
import router from './router';
import './styles/tokens.css';
import './styles/workspace-pages.css';

const app = createApp(App);

app.use(pinia);
app.use(vuetify);
app.use(router);

app.mount('#app');
