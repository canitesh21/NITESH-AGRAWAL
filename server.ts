import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, Schema } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const upload = multer({ storage: multer.memoryStorage() });

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

  // API endpoint for invoice extraction
  app.post('/api/extract-invoice', upload.single('invoice'), async (req, res) => {
    try {
      if (!req.file && !req.body.imageBase64) {
        return res.status(400).json({ error: 'No invoice file or base64 provided.' });
      }

      let fileBuffer: Buffer;
      let mimeType: string;

      if (req.file) {
        fileBuffer = req.file.buffer;
        mimeType = req.file.mimetype;
      } else {
        const base64Data = req.body.imageBase64;
        const matches = base64Data.match(/^data:(.+);base64,(.+)$/);
        if (matches) {
          mimeType = matches[1];
          fileBuffer = Buffer.from(matches[2], 'base64');
        } else {
          mimeType = req.body.mimeType || 'application/pdf';
          fileBuffer = Buffer.from(base64Data, 'base64');
        }
      }

      const base64String = fileBuffer.toString('base64');

      const prompt = `You are an expert Indian GST Accounting and Tax Auditor. Analyze this invoice document (PDF or image) and extract all details with 100% precision for Indian GST compliance (Tally ERP, Zoho Books, Marg ERP).

Extract the following JSON structure:
- supplierName (string)
- supplierGstin (string, 15 chars, e.g. 22AAAAA0000A1Z5 or empty if unreadable)
- customerName (string)
- customerGstin (string, 15 chars or empty)
- invoiceNumber (string)
- invoiceDate (string, YYYY-MM-DD format if possible)
- isTaxInvoice (boolean, true if marked as Tax Invoice / Bill of Supply)
- placeOfSupply (string, Indian State name or code, e.g. "Maharashtra", "Karnataka", "Delhi", etc.)
- currency (string, e.g. "INR", "USD", "EUR", etc.)
- exchangeRate (number, 1 if INR or foreign currency exchange rate to INR)
- category (string, choose one of: "Software / IT", "Office Supplies", "Travel & Transport", "Consulting", "Raw Materials", "Utilities", "Marketing", "Others")
- lineItems (array of objects):
  - description (string)
  - hsnSacCode (string, 2 to 8 digits HSN or SAC)
  - taxableValue (number, in original currency)
  - gstRate (number: 0, 5, 12, 18, 28, 40, or 0 if exempt/nil)
  - cgst (number, in original currency)
  - sgst (number, in original currency)
  - igst (number, in original currency)
  - total (number, in original currency)
- invoiceTotal (number, total amount in original currency)
- subTotal (number, taxable value sum)
- totalTax (number, sum of CGST + SGST + IGST)
- notes (string, any remarks or unreadable data warnings)
- natureOfGoodsOrServices (string, concise summary of nature of goods or services)
- itcStatus (string, exactly "Eligible" or "Blocked" based on CGST Act 2017 Sections 16 and 17(5))
- itcReason (string, short statutory reason under CGST Sec 16 or Sec 17(5) e.g. "Eligible under Sec 16", or "Blocked under Sec 17(5) - Food and Beverages / Motor Vehicles / Personal Consumption")

Ensure calculations are verified. If CGST and SGST are present, they should be equal halves of the GST rate for intra-state (where supplier state prefix matches place of supply state code), and IGST for inter-state. Evaluate Input Tax Credit (ITC) eligibility strictly as per CGST Act, 2017 Sections 16 and 17(5).`;

      const responseSchema: Schema = {
        type: Type.OBJECT,
        properties: {
          supplierName: { type: Type.STRING },
          supplierGstin: { type: Type.STRING },
          customerName: { type: Type.STRING },
          customerGstin: { type: Type.STRING },
          invoiceNumber: { type: Type.STRING },
          invoiceDate: { type: Type.STRING },
          isTaxInvoice: { type: Type.BOOLEAN },
          placeOfSupply: { type: Type.STRING },
          currency: { type: Type.STRING },
          exchangeRate: { type: Type.NUMBER },
          category: { type: Type.STRING },
          lineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                hsnSacCode: { type: Type.STRING },
                taxableValue: { type: Type.NUMBER },
                gstRate: { type: Type.NUMBER },
                cgst: { type: Type.NUMBER },
                sgst: { type: Type.NUMBER },
                igst: { type: Type.NUMBER },
                total: { type: Type.NUMBER },
              },
              required: ['description', 'taxableValue', 'gstRate', 'total']
            }
          },
          invoiceTotal: { type: Type.NUMBER },
          subTotal: { type: Type.NUMBER },
          totalTax: { type: Type.NUMBER },
          notes: { type: Type.STRING },
          natureOfGoodsOrServices: { type: Type.STRING },
          itcStatus: { type: Type.STRING },
          itcReason: { type: Type.STRING }
        },
        required: ['supplierName', 'invoiceNumber', 'invoiceDate', 'invoiceTotal', 'lineItems', 'itcStatus']
      };

      const modelName = 'gemini-3.5-flash-lite';
      const aiResponse = await ai.models.generateContent({
        model: modelName,
        contents: [
          {
            inlineData: {
              mimeType: mimeType,
              data: base64String
            }
          },
          {
            text: prompt
          }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: responseSchema,
          temperature: 0.1
        }
      });

      const textResult = aiResponse.text;
      if (!textResult) {
        throw new Error('Empty response from Gemini AI model');
      }

      const parsedData = JSON.parse(textResult);

      // Perform validation checks
      const warnings: string[] = [];
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

      if (parsedData.supplierGstin && !gstinRegex.test(parsedData.supplierGstin)) {
        warnings.push(`Supplier GSTIN "${parsedData.supplierGstin}" format is invalid (Expected 15 chars like 22AAAAA0000A1Z5).`);
      }
      if (parsedData.customerGstin && !gstinRegex.test(parsedData.customerGstin)) {
        warnings.push(`Customer GSTIN "${parsedData.customerGstin}" format is invalid.`);
      }

      if (!parsedData.invoiceNumber) {
        warnings.push('Missing Invoice Number.');
      }
      if (!parsedData.invoiceDate) {
        warnings.push('Missing Invoice Date.');
      }

      // Check line item math
      let calculatedSubTotal = 0;
      let calculatedTaxTotal = 0;
      let calculatedGrandTotal = 0;

      parsedData.lineItems.forEach((item: any, idx: number) => {
        const taxable = Number(item.taxableValue) || 0;
        const rate = Number(item.gstRate) || 0;
        const cgst = Number(item.cgst) || 0;
        const sgst = Number(item.sgst) || 0;
        const igst = Number(item.igst) || 0;
        const itemTax = cgst + sgst + igst;
        const expectedTax = taxable * (rate / 100);

        calculatedSubTotal += taxable;
        calculatedTaxTotal += itemTax;
        calculatedGrandTotal += (taxable + itemTax);

        if (Math.abs(itemTax - expectedTax) > 1.0) {
          warnings.push(`Line item #${idx + 1} (${item.description}): Tax amount (${itemTax}) does not match GST rate ${rate}% on taxable value ${taxable} (Expected ~${expectedTax.toFixed(2)}).`);
        }
      });

      if (Math.abs(calculatedGrandTotal - (parsedData.invoiceTotal || 0)) > 2.0) {
        warnings.push(`Invoice Total (${parsedData.invoiceTotal}) does not match sum of taxable value + tax (${calculatedGrandTotal.toFixed(2)}).`);
      }

      const resultWithValidation = {
        ...parsedData,
        id: 'inv_' + Math.random().toString(36).substring(2, 9),
        fileName: req.file ? req.file.originalname : 'uploaded_invoice',
        extractedAt: new Date().toISOString(),
        validationWarnings: warnings,
        isValid: warnings.length === 0
      };

      res.json(resultWithValidation);
    } catch (err: any) {
      console.error('Invoice extraction error:', err);
      res.status(500).json({ error: err.message || 'Failed to extract invoice data.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
