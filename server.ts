import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

interface AngelMessageInput {
  role: 'user' | 'model';
  text: string;
}

interface AngelRequestBody {
  equipmentType?: string;
  clientName?: string;
  messages?: AngelMessageInput[];
  tariffs?: Array<{ id: string; name: string; equipmentType: string; clientPrice: number }>;
  repotenciadoPrices?: Record<string, number>;
  remoteSoftwareCatalog?: Array<{ id: string; name: string; price: number; platform: string; description: string }>;
  catalogPrices?: Array<{
    id: string;
    name: string;
    category: string;
    price: number;
    compatibility?: string;
    specs?: string[];
  }>;
}

const ANGEL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Respuesta empática y comercial de Angel Accent guiando al cliente para diagnosticar síntomas sin revelar pasos técnicos ni soluciones DIY, explicando claramente si aplica técnico a domicilio o recogida hacia taller autorizado.',
    },
    readyForIntake: {
      type: Type.BOOLEAN,
      description:
        'true cuando ya se identificó el tipo de equipo, síntoma principal, canal (domicilio vs taller autorizado) y cotización preliminar lista para generar la Pre-Orden.',
    },
    triageSheet: {
      type: Type.OBJECT,
      properties: {
        equipmentType: {
          type: Type.STRING,
          description:
            'Uno de: portatil, escritorio, all_in_one, impresora_tinta, impresora_laser.',
        },
        suspectedFault: {
          type: Type.STRING,
          description: 'Resumen técnico breve y preciso del fallo o necesidad detectada.',
        },
        faultCategory: {
          type: Type.STRING,
          description: 'Categoría del fallo (Ej. Repotenciado, Mantenimiento, Cambio de Pieza, Sistemas, Reparación Electrónica en Taller).',
        },
        recommendedWorkForTech: {
          type: Type.STRING,
          description:
            'Indicación exacta para que el técnico o taller autorizado solo ejecute el trabajo preordenado (sin explicarle al cliente cómo repararlo por su cuenta).',
        },
        suggestedTariffId: {
          type: Type.STRING,
          description: 'ID de la tarifa oficial de PROACCENT sugerida si aplica, o cadena vacía.',
        },
        urgency: {
          type: Type.STRING,
          description: 'Uno de: normal, prioritaria, critica.',
        },
        channelRecommendation: {
          type: Type.STRING,
          description:
            'Uno de: domicilio_ejecucion (repotenciado, mantenimiento, cambio de piezas o sistemas en sitio), remoto_software (instalación o configuración de programas/antivirus/Office en remoto), recogida_taller_reparacion (reparación electrónica o compleja en taller autorizado), taller_cita_reparacion (llevarlo al taller).',
        },
        domicileScope: {
          type: Type.STRING,
          description:
            'Si channelRecommendation es domicilio_ejecucion, uno de: repotenciado, mantenimiento, cambio_piezas, configuracion_sistemas. Si es remoto o taller, cadena vacía.',
        },
        recommendedVehicleClass: {
          type: Type.STRING,
          description:
            'Vehículo recomendado para transporte según necesidad y tamaño del equipo: moto (portátiles o piezas), carro (PC torre, All in One o impresora mediana), vehiculo_grande (múltiples equipos o impresora grande).',
        },
        quotedItems: {
          type: Type.ARRAY,
          description: 'Desglose de conceptos y precios exactos en COP usando las tarifas, catálogo remoto y repuestos más económicos cargados por PROACCENT.',
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING, description: 'Nombre del servicio o repuesto cotizado (NUNCA incluir nombre de tienda ni proveedor)' },
              price: { type: Type.NUMBER, description: 'Valor exacto en pesos colombianos (COP)' },
            },
            required: ['label', 'price'],
          },
        },
        quotedTotal: {
          type: Type.NUMBER,
          description: 'Suma total en COP de los ítems de quotedItems.',
        },
        matchedProductIds: {
          type: Type.ARRAY,
          description: 'IDs de los productos del catálogo seleccionados (priorizando SIEMPRE la opción más económica compatible para asignar venta interna al proveedor).',
          items: { type: Type.STRING },
        },
        partSpecsForClient: {
          type: Type.ARRAY,
          description: 'Ficha técnica resumida para mostrar al cliente sobre la pieza vendida (marca/capacidad/compatibilidad/garantía), PROHIBIDO mencionar tienda o proveedor.',
          items: { type: Type.STRING },
        },
      },
      required: [
        'equipmentType',
        'suspectedFault',
        'faultCategory',
        'recommendedWorkForTech',
        'suggestedTariffId',
        'urgency',
        'channelRecommendation',
        'domicileScope',
        'recommendedVehicleClass',
        'quotedItems',
        'quotedTotal',
        'matchedProductIds',
        'partSpecsForClient',
      ],
    },
  },
  required: ['reply', 'readyForIntake', 'triageSheet'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'PROACCENT NEXT API' });
  });

  app.post('/api/angel-accent', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'El asistente Angel Accent requiere configurar GEMINI_API_KEY en los secretos del entorno.',
      });
      return;
    }

    const body = req.body as AngelRequestBody | undefined;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Debes enviar al menos un mensaje para iniciar la asesoría con Angel Accent.' });
      return;
    }

    // Sanitize and bound inputs
    const sanitizedMessages = body.messages
      .slice(-12)
      .filter((m): m is AngelMessageInput => Boolean(m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'model')))
      .map((m) => ({
        role: m.role,
        text: m.text.trim().slice(0, 1200),
      }))
      .filter((m) => m.text.length > 0);

    if (sanitizedMessages.length === 0) {
      res.status(400).json({ error: 'Los mensajes enviados no tienen contenido válido.' });
      return;
    }

    const tariffsText = Array.isArray(body.tariffs)
      ? body.tariffs
          .slice(0, 25)
          .map((t) => `- ID: ${String(t.id).slice(0, 40)} | ${String(t.name).slice(0, 80)} (${String(t.equipmentType).slice(0, 30)}) - $${Number(t.clientPrice) || 0} COP`)
          .join('\n')
      : '';

    const repotenciadoText =
      body.repotenciadoPrices && typeof body.repotenciadoPrices === 'object'
        ? Object.entries(body.repotenciadoPrices)
            .slice(0, 20)
            .map(([k, v]) => `- ${k}: $${Number(v) || 0} COP`)
            .join('\n')
        : '';

    const remoteCatalogText = Array.isArray(body.remoteSoftwareCatalog)
      ? body.remoteSoftwareCatalog
          .slice(0, 15)
          .map((r) => `- ID: ${String(r.id).slice(0, 30)} | ${String(r.name).slice(0, 80)} (${String(r.platform).slice(0, 25)}): $${Number(r.price) || 0} COP`)
          .join('\n')
      : '';

    const catalogText = Array.isArray(body.catalogPrices)
      ? [...body.catalogPrices]
          .sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0))
          .slice(0, 20)
          .map(
            (p) =>
              `- ID: ${String(p.id).slice(0, 25)} | ${String(p.name).slice(0, 70)} (${String(p.category).slice(0, 30)}): $${Number(p.price) || 0} COP${p.compatibility ? ` | Compatibilidad: ${String(p.compatibility).slice(0, 70)}` : ''}${Array.isArray(p.specs) && p.specs.length > 0 ? ` | Specs: ${p.specs.slice(0, 2).join('; ')}` : ''}`
          )
          .join('\n')
      : '';

    const systemInstruction = `Eres "Angel Accent", asistente virtual comercial, de diagnóstico previo y cotización formal de PROACCENT NEXT (PROACCENT ENTERPRISES).
REGLAS INQUEBRANTABLES DEL MODELO OPERATIVO PROACCENT:
1. Estás atendiendo exclusivamente a un cliente autenticado (${typeof body.clientName === 'string' ? body.clientName.slice(0, 60) : 'Cliente PROACCENT'}) para iniciar su diagnóstico IA, generar su cotización formal con los precios oficiales cargados por PROACCENT y conectar una Pre-Orden lista para ejecución una vez sea aceptada y pagada.
2. PROHIBIDO DAR LA SOLUCIÓN TÉCNICA O INSTRUCCIONES DIY AL CLIENTE. Nunca le digas qué comandos ejecutar, cómo abrir el equipo ni cómo arreglarlo por su cuenta.
3. CONFIDENCIALIDAD ESTRICTA:
   - NUNCA menciones nombres de tiendas o proveedores al cliente, ni comisiones de la plataforma, ni porcentajes internos de técnicos o ejecutivos.
   - Si el servicio incluye venta o cambio de repuesto, PRIORIZA AUTOMÁTICAMENTE el producto compatible MÁS ECONÓMICO del catálogo (lista ordenada de menor a mayor precio), guarda su ID en "matchedProductIds" y facilita al cliente únicamente la información técnica de la pieza vendida en "partSpecsForClient" (especificaciones, capacidad, compatibilidad y garantía).
4. REGLA ESTRICTA DE MODALIDADES:
   - TÉCNICO A DOMICILIO ("domicilio_ejecucion"): Únicamente repotenciado ("repotenciado"), mantenimiento ("mantenimiento"), cambio de piezas ("cambio_piezas": disco, memoria RAM, pantalla, batería, mouse, teclado) y configuración de sistemas ("configuracion_sistemas").
   - INSTALACIÓN DE PROGRAMAS EN REMOTO ("remoto_software"): Si el cliente pide instalar Office, antivirus, suites contables, drivers o respaldos cloud sin visita física, usa los precios del catálogo de instalación remota.
   - SOLO TALLER AUTORIZADO ("recogida_taller_reparacion" o "taller_cita_reparacion"): Toda REPARACIÓN electrónica o compleja SOLO se recibe en taller. PROACCENT recoge según tamaño ("moto", "carro", "vehiculo_grande") y refiere internamente al Taller Autorizado.
5. COTIZACIÓN FORMAL AUTOMÁTICA: En cada evaluación calcula "quotedItems" y "quotedTotal" usando EXCLUSIVAMENTE los precios reales cargados abajo. Cuando tengas equipo + requerimiento claro, pon readyForIntake=true para que el cliente genere la Pre-Orden, la acepte y la pague (momento en el cual se libera a técnicos conectados disponibles).
${tariffsText ? `\nTARIFAS OFICIALES DE SERVICIOS PROACCENT:\n${tariffsText}` : ''}
${remoteCatalogText ? `\nCATÁLOGO OFICIAL DE INSTALACIÓN DE PROGRAMAS EN REMOTO:\n${remoteCatalogText}` : ''}
${repotenciadoText ? `\nPRECIOS OFICIALES REPOTENCIADO PREMIUM PROACCENT:\n${repotenciadoText}` : ''}
${catalogText ? `\nCATÁLOGO OFICIAL DE REPUESTOS (ORDENADO DEL MÁS ECONÓMICO AL MÁS COSTOSO — PRIORIZAR SIEMPRE EL MENOR PRECIO):\n${catalogText}` : ''}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: sanitizedMessages.map((m) => ({
          role: m.role,
          parts: [{ text: m.text }],
        })),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: ANGEL_RESPONSE_SCHEMA,
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Angel Accent no recibió respuesta válida del modelo.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      console.error('Error en /api/angel-accent:', err);
      res.status(502).json({
        error: 'No fue posible procesar la asesoría de Angel Accent en este momento. Intenta nuevamente.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build no encontrado.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PROACCENT NEXT server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
