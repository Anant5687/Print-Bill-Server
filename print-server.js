import express from "express";
import cors from "cors";
import escpos from "escpos";
import Adapter from "./Adapter.js";

// Assign the adapter to escpos
escpos.USB = Adapter;

const app = express();
app.use(cors());
app.use(express.json());

const port = 5001;

app.post("/print", async (req, res) => {
  try {
    const { text, lines } = req.body;

    if (!text && !lines) {
      return res.status(400).json({ error: "No text or lines provided" });
    }

    // Find device
    const device = new escpos.USB();

    if (!device) {
      return res.status(500).json({ error: "USB Printer not found" });
    }

    const printer = new escpos.Printer(device);

    device.open(function (error) {
      if (error) {
        console.error("Printer open error:", error);
        return res.status(500).json({ error: "Failed to open printer", details: error.message });
      }

      if (text) {
        printer.text(text);
      } else if (lines && Array.isArray(lines)) {
        lines.forEach(line => printer.text(line));
      }

      printer
        .feed(2)
        .cut()
        .close();

      res.json({ message: "Printed successfully" });
    });

  } catch (error) {
    console.error("Print error:", error);
    // Catch-all for device instantiation validation or other sync errors
    res.status(500).json({ error: "Failed to print", details: error.message });
  }
});

app.post("/print-bill", async (req, res) => {
  try {
    const {
      restaurantName, address, orderId, platform, platformId,
      pickupTime, items, instructions, subTotal, itemDiscount,
      taxes, charges, totalQty, grandTotal, paymentMode,
      customer, placedAt
    } = req.body;

    if (!items || !Array.isArray(items)) {
      return res.status(400).json({ error: "Invalid items data" });
    }

    // Find device
    const device = new escpos.USB();

    if (!device) {
      return res.status(500).json({ error: "USB Printer not found" });
    }

    const printer = new escpos.Printer(device);

    device.open(function (error) {
      if (error) {
        console.error("Printer open error:", error);
        return res.status(500).json({ error: "Failed to open printer", details: error.message });
      }

      // 1. Header (Restaurant Name Big & Bold)
      printer.align('ct');
      if (restaurantName) {
        printer.style('b').size(1, 1).text(restaurantName).style('normal').size(0, 0);
        printer.feed(1);
      }
      if (address) {
        printer.text(address);
      }

      // 2. Order ID (Bold, White BG)
      if (orderId) {
        printer.feed(1);
        printer.style('b').size(1, 1).text(`Order # ${orderId}`).style('normal').size(0, 0);
        printer.feed(1);
      }

      // 3. Platform Info
      if (platform) printer.style('b').text(platform).style('normal');
      if (platformId) printer.text(`Platform ID: ${platformId}`);
      if (pickupTime) printer.text(`Pickup By: ${pickupTime}`);
      printer.text("--------------------------------");

      // 4. Items (Bold Name)
      printer.align('lt').style('b').text("Order").style('normal');
      printer.text("--------------------------------");

      items.forEach(item => {
        const qty = (item.qty || 1) + "x";
        const price = (item.price || 0).toFixed(2);

        // Item Line: Bold Name
        // Qty Name ............ Price
        printer.tableCustom([
          { text: `${qty} ${item.name}`, align: "LEFT", width: 0.75, style: 'B' },
          { text: price, align: "RIGHT", width: 0.25 }
        ]);

        // Discount Line: Small
        if (item.discount) {
          printer.size(0, 0).text(`  Discount: ${item.discount.toFixed(2)}`);
        }
      });

      printer.text("--------------------------------");

      // 5. Instructions
      if (instructions) {
        printer.setReverseColors(true).text(`Order Instructions ::: ${instructions}`).setReverseColors(false);
        printer.text("--------------------------------");
      }

      // 6. Totals
      const printRow = (label, value) => {
        printer.tableCustom([
          { text: label, align: "LEFT", width: 0.75 },
          { text: value, align: "RIGHT", width: 0.25 }
        ]);
      };

      if (subTotal) printRow("Sub Total:", subTotal.toFixed(2));
      if (itemDiscount) printRow("Discount:", itemDiscount.toFixed(2));

      if (taxes && Array.isArray(taxes)) {
        taxes.forEach(tax => printRow(tax.label, tax.value.toFixed(2)));
      }

      if (charges && Array.isArray(charges)) {
        charges.forEach(charge => printRow(charge.label, charge.value.toFixed(2)));
      }

      printer.text("--------------------------------");

      if (totalQty) printer.text(`Total Qty: ${totalQty}`);

      // Grand Total: Single Line, Bold, Large
      if (grandTotal) {
        printer.feed(1);
        printer.align('rt');
        printer.style('b').size(1, 1).text(`Bill Total Value: ${grandTotal.toFixed(2)}`).style('normal').size(0, 0);
        printer.align('ct'); // Reset to center
      }

      printer.text("--------------------------------");

      // 7. Footer
      printer.style('b').text("PAID").style('normal');
      if (paymentMode) {
        printer.tableCustom([
          { text: "Payment_Gateway", align: "LEFT", width: 0.50 }, // Hardcoded label from image or use variable
          { text: grandTotal ? grandTotal.toFixed(2) : "", align: "RIGHT", width: 0.50 }
        ]);
      }
      printer.text("--------------------------------");

      // Customer Info
      if (customer) {
        printer.align('lt').style('b').text("Customer Details").style('normal');

        if (customer.name) printer.text(`Name: ${customer.name}`);
        if (customer.phone) printer.text(`Phone: ${customer.phone}`);
        if (customer.address) printer.text(`Address: ${customer.address}`);
      }

      printer.text("--------------------------------");
      if (placedAt) printer.text(`Placed At: ${placedAt}`);
      printer.text("--------------------------------");

      // Barcode
      // if (platformId || orderId) {
      //   const code = platformId || orderId;
      //   // EAN13 or CODE128, image looks like 128
      //   printer.align('ct').barcode(code, "CODE128", { width: 2, height: 50 });
      // }

      // // Extra feed before cut to ensure nothing is chopped off
      // printer.feed(5);
      // printer.text("--------------------------------");
      // printer.feed(5);

      // Send raw "Feed and Cut" command (GS V 66 0) because standard cut() failing
      // 1D 56 42 00
      printer.raw(Buffer.from([0x1d, 0x56, 0x42, 0x00]));

      // Delay closing to ensure data is transferred and processed
      setTimeout(() => {
        printer.close();
        res.json({ message: "Bill printed successfully" });
      }, 1000);
    });

  } catch (error) {
    console.error("Print error:", error);
    res.status(500).json({ error: "Failed to print bill", details: error.message });
  }
});

const server = app.listen(port, () => {
  console.log(`Print server running on port ${port}`);
});

server.on('error', (e) => {
  console.error('Server error:', e);
});
