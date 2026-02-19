import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { SettingsProvider } from './context/SettingsContext';
import { QueryProvider } from './context/QueryContext';
import { ScenarioProvider } from './context/ScenarioContext';
import { ActiveCaseProvider } from './context/ActiveCaseContext';
import './styles/index.css';
import { registerServiceWorker } from './utils/serviceWorkerRegistration';

// OpenTelemetry setup
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request';

const otelEnabled = String(import.meta.env.VITE_OTEL_ENABLED ?? '').toLowerCase() === 'true';
const otelEndpoint = String(import.meta.env.VITE_OTEL_ENDPOINT ?? 'http://localhost:4318/v1/traces');

if (otelEnabled && typeof window !== 'undefined') {
  try {
    const exporter = new OTLPTraceExporter({ url: otelEndpoint });
    const provider = new WebTracerProvider();
    provider.addSpanProcessor(new SimpleSpanProcessor(exporter));
    provider.register();

    registerInstrumentations({
      instrumentations: [
        new FetchInstrumentation(),
        new XMLHttpRequestInstrumentation(),
      ],
    });
  } catch (error) {
    console.warn('OpenTelemetry init skipped:', error);
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element not found');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <SettingsProvider>
      <QueryProvider>
        <ActiveCaseProvider>
          <ScenarioProvider>
            <App />
          </ScenarioProvider>
        </ActiveCaseProvider>
      </QueryProvider>
    </SettingsProvider>
  </React.StrictMode>
);

registerServiceWorker();
