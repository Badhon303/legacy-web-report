const express = require('express');
const bodyParser = require('body-parser');
const { sql, poolPromise, initDbConnection } = require('./db-adapter');
const bcrypt = require('bcrypt');
require('dotenv').config();
const cors = require('cors');
let inventory = [];
let items = [];
const app = express();
const jwt = require('jsonwebtoken');
const session = require('express-session');
const path = require('path');
const port = process.env.PORT || 3000;
const ExcelJS = require('exceljs');
const createCsvWriter = require('csv-writer').createObjectCsvWriter;


app.use(cors());
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// ✅ Step 1: Configure Session Middleware FIRST
app.use(session({
    secret: '672fd71f28dbd9cbad8b245c2099e73eda61b097cd69aaf57490c5f5a0b08fd1', // Strong key
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, httpOnly: true, maxAge: 30 * 60 * 1000 } // Secure should be true in HTTPS
}));

app.use(cors()); // CORS middleware

// ✅ Step 2: Set Static Folder AFTER Session Middleware
app.use(express.static(path.join(__dirname, 'public')));

// ✅ Step 3: Handle Root Route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ✅ Step 4: API to Check If User Is Logged In
app.get('/checkSession', (req, res) => {
    res.json({ loggedIn: !!req.session.user }); // Check session for user existence
});

// ✅ Step 5: Protect report.html Properly
app.get('/get-report', (req, res) => {
    if (!req.session.user) {
        console.log('User not logged in, redirecting to login page...');
        return res.redirect('/'); // Redirect to login page if not logged in
    }
    // Serve the report page if logged in
    res.sendFile(path.join(__dirname, 'public', 'report.html'));
});

// ✅ Step 6: Logout API
app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        console.log('User logged out, redirecting to login page...');
        res.redirect('/'); // Redirect to login page after logout
    });
});

// Database connection is handled by db-adapter.js (PostgreSQL)

// Function to Get User from Database
const getUserFromDatabase = async (username) => {
    try {
        const pool = await sql.connect(); // db-adapter handles connection
        const result = await pool.request()
            .input('username', sql.NVarChar, username)
            .query('SELECT UserId,Username, Password, Role FROM Users WHERE Username = @username');

        console.log('Database query result:', result.recordset);
        return result.recordset[0] || null;
    } catch (err) {
        console.error('Error querying database:', err);
        throw err;
    }
};

// Add Supplier Endpoint
app.post('/addSupplier', async (req, res) => {
    const { supplierId, rbu, date, name, address, phone,male,female,others, category } = req.body;

    if (!supplierId || !rbu || !date || !name || !address || !phone || male === undefined || female=== undefined || others === undefined || !category) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
       .input('supplierId', sql.NVarChar, supplierId)
		.input('rbu', sql.NVarChar, rbu)
		.input('date', sql.Date, date)
		.input('name', sql.NVarChar, name)
		.input('address', sql.NVarChar, address)
		.input('phone', sql.NVarChar, phone)
		.input('male', sql.Int, male)       // Corrected parameter name
		.input('female', sql.Int, female)   // Corrected parameter name
		.input('others', sql.Int, others)   // Corrected parameter name
		.input('category', sql.NVarChar, category)
            .query('INSERT INTO dbo.Suppliers (SupplierId, Rbu, Date, Name, Address, Phone,Male, Female, Others, Category) VALUES (@supplierId, @rbu, @date, @name, @address, @phone,@male,@female,@others,@category)');

        res.status(200).json({ status: 'success', message: 'Supplier added successfully.' });
    } catch (err) {
        console.error('Error adding supplier:', err.message);
        res.status(500).json({ status: 'error', message: 'Error adding supplier.', error: err.message });
    }
});

// Add User Endpoint
app.post('/addUser', async (req, res) => {
    const { username, password, role } = req.body;

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        const pool = await poolPromise;
        await pool.request()
            .input('username', sql.NVarChar, username)
            .input('password', sql.NVarChar, hashedPassword)
            .input('role', sql.NVarChar, role)
            .query('INSERT INTO dbo.Users (Username, Password, Role) VALUES (@username, @password, @role)');

        res.status(200).json({ status: 'success', message: 'User added successfully.' });
    } catch (err) {
        console.error('Error adding user:', err.message);
        res.status(500).json({ status: 'error', message: 'Error adding user.' });
    }
});

// Login User Endpoint
// Login User Endpoint
app.post('/loginUser', async (req, res) => {
    const { username, password } = req.body;
    console.log('Login request received:', { username });

    try {
        // Fetch user details from the database
        const user = await getUserFromDatabase(username);
        console.log('Fetched User:', user);  // Log the user details

        if (user) {
            console.log('Checking password...');
            
            // Compare the plain-text password with the hashed password stored in the database
            const match = await bcrypt.compare(password, user.Password);

            if (match) {
                console.log('Password match!');
				
				  // Set the session to remember the user
                req.session.user = user.Username;  // Store username or any other data in session
                console.log('User logged in:', user.Username);

                // Log login details after successful login
                const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';
                const deviceInfo = req.headers['user-agent'] || 'unknown';

                // Ensure UserId and Username are correctly fetched
                const userId = user.UserId; 
                const userName = user.Username; // Match the exact column name in your database
                console.log('UserId:', userId, 'Username:', userName);

                // Log the login attempt
                console.log('Logging login attempt...');
                await logUserLogin(userId, userName, 'app', ipAddress, deviceInfo); // Pass userName as well
                console.log('Login details logged');

                // Return login success response
                return res.status(200).json({
                    status: 'success',
                    message: 'Login successful',
                    role: user.Role || 'unknown',
                });
            } else {
                console.log('Password mismatch');
                return res.status(401).json({ status: 'error', message: 'Invalid username or password' });
            }
        } else {
            console.log('User not found');
            return res.status(401).json({ status: 'error', message: 'Invalid username or password' });
        }
    } catch (error) {
        console.error('Error during login:', error);
        res.status(500).json({ status: 'error', message: 'Server error, please try again later.' });
    }
});

// Function to log user login details
async function logUserLogin(userId, userName, loginMethod, ipAddress, deviceInfo) {
    const query = `
        INSERT INTO user_login_logs (UserId, Username, login_time, login_method, ip_address, device_info) 
        VALUES (@userId, @userName, @loginTime, @loginMethod, @ipAddress, @deviceInfo);
    `;
    
    console.log('Logging login attempt...', {
        userId: userId,
        userName: userName,
        ipAddress: ipAddress,
        deviceInfo: deviceInfo
    });

    // Get the current date and time for login_time
    const loginTime = new Date();

    try {
        const pool = await sql.connect();

        // Run the query
        await pool.request()
            .input('userId', sql.Int, userId)  // Pass UserId as INT
            .input('userName', sql.NVarChar, userName)  // Pass Username
            .input('loginTime', sql.DateTime, loginTime)  // Pass current date and time
            .input('loginMethod', sql.NVarChar, loginMethod)  // Pass login method
            .input('ipAddress', sql.NVarChar, ipAddress)  // Pass IP Address
            .input('deviceInfo', sql.NVarChar, deviceInfo)  // Pass Device Info
            .query(query);

        console.log('Login details logged successfully!');
    } catch (error) {
        console.error('Error logging login details:', error);
    }
}

// Add Delivery Data

app.post('/addDelivery', async (req, res) => {
    const { fromRBU, toRBU, date, productType, quantity } = req.body;

    if (!fromRBU || !toRBU || !date || !productType || quantity == null) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('fromRBU', sql.NVarChar, fromRBU)
            .input('toRBU', sql.NVarChar, toRBU)
            .input('date', sql.Date, date)
            .input('productType', sql.NVarChar, productType)
            .input('quantity', sql.Float, quantity)
            .query('INSERT INTO dbo.Delivery (FromRBU, ToRBU, Date, ProductType, Quantity) OUTPUT INSERTED.id VALUES (@fromRBU, @toRBU, @date, @productType, @quantity)');

        const id = result.recordset[0].id;
        res.status(200).json({ status: 'success', message: 'Delivery details added successfully.', id: id });
    } catch (err) {
        console.error('Error adding delivery:', err.message);
        res.status(500).json({ status: 'error', message: 'Error adding delivery.', error: err.message });
    }
});


// Add Production Data

app.post('/addProduction', async (req, res) => {
    const { date, productType, quantity } = req.body;

    if (!date || !productType || quantity == null) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('date', sql.Date, date)
            .input('productType', sql.NVarChar, productType)
            .input('quantity', sql.Float, quantity)
            .query('INSERT INTO dbo.Production (Date, ProductType, Quantity) OUTPUT INSERTED.id VALUES (@date, @productType, @quantity)');

        const id = result.recordset[0].id;
        res.status(200).json({ status: 'success', message: 'Production details added successfully.', id });
    } catch (err) {
        console.error('Error adding Production:', err.message);
        res.status(500).json({ status: 'error', message: 'Error adding Production.', error: err.message });
    }
});


// Add FCTORY Suppliers Data
app.post('/addFactorySuppliers', async (req, res) => {
    console.log('Received body:', req.body);
    
    // Better validation
    const { date, supplierId, productType, quantity } = req.body;
    
    if (!date || !supplierId || !productType || quantity === undefined || quantity === null) {
        console.log('Missing fields:', { date, supplierId, productType, quantity });
        return res.status(400).json({ 
            status: 'error', 
            message: 'All fields are required.',
            received: req.body 
        });
    }

    // Validate quantity is a number
    if (isNaN(quantity)) {
        return res.status(400).json({ 
            status: 'error', 
            message: 'Quantity must be a number.' 
        });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('date', sql.Date, new Date(date)) // Convert string to Date object
            .input('supplierId', sql.NVarChar, supplierId)
            .input('productType', sql.NVarChar, productType)
            .input('quantity', sql.Float, parseFloat(quantity))
            .query(`
                INSERT INTO dbo.FactorySuppliers (Date, supplierId, ProductType, Quantity, CreatedAt)
                OUTPUT INSERTED.id
                VALUES (@date, @supplierId, @productType, @quantity, GETDATE())
            `);

        const id = result.recordset[0].id;
        res.status(200).json({ 
            status: 'success', 
            message: 'Factory Receive details added successfully.', 
            id 
        });
    } catch (err) {
        console.error('Error adding Production:', err);
        res.status(500).json({ 
            status: 'error', 
            message: 'Error adding Production.', 
            error: err.message,
            stack: err.stack 
        });
    }
});


// Add FCTORY Issue Data
app.post('/addFactoryIssue', async (req, res) => {
    console.log('Request received at /addFactoryIssue');
    console.log('Headers:', req.headers);
    console.log('Received body:', req.body);
    
    // Better validation
    const { date, supplierId, productType, quantity } = req.body;
    
    if (!date || !supplierId || !productType || quantity === undefined || quantity === null) {
        console.log('Missing fields:', { date, supplierId, productType, quantity });
        return res.status(400).json({ 
            status: 'error', 
            message: 'All fields are required.',
            received: req.body 
        });
    }

    // Validate quantity is a number
    if (isNaN(quantity)) {
        return res.status(400).json({ 
            status: 'error', 
            message: 'Quantity must be a number.' 
        });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('date', sql.Date, new Date(date)) // Convert string to Date object
            .input('supplierId', sql.NVarChar, supplierId)
            .input('productType', sql.NVarChar, productType)
            .input('quantity', sql.Float, parseFloat(quantity))
            .query(`
                INSERT INTO dbo.FactoryIssue (Date, supplierId, ProductType, Quantity, CreatedAt)
                OUTPUT INSERTED.id
                VALUES (@date, @supplierId, @productType, @quantity, GETDATE())
            `);

        const id = result.recordset[0].id;
        res.status(200).json({ 
            status: 'success', 
            message: 'Factory Issue details added successfully.', 
            id 
        });
    } catch (err) {
        console.error('Error adding Production:', err);
        res.status(500).json({ 
            status: 'error', 
            message: 'Error adding Production.', 
            error: err.message,
            stack: err.stack 
        });
    }
});








// Endpoint to receive delivery
app.post('/receiveDelivery', async (req, res) => {
    console.log("Incoming request body:", req.body); // Log the incoming request body for debugging

    // Destructure the incoming request body
    const { id, rbu, date } = req.body;

    // Check for required fields
    if (!id || !rbu || !date) {
        console.error("Missing required fields:", { id, rbu, date });
        return res.status(400).json({ error: "Missing required fields (id, rbu, or date)" });
    }

    try {
        const pool = await poolPromise;

        // Query the Delivery table for the ProductType and Quantity using the Delivery ID
        const result = await pool.request()
            .input('id', sql.Int, id)
            .query('SELECT id, fromRBU,ProductType, Quantity FROM dbo.Delivery WHERE id = @id');

        if (result.recordset.length === 0) {
            console.error("Delivery ID not found:", id);
            return res.status(404).json({ error: "Delivery ID not found" });
        }

        const delivery = result.recordset[0];
        const { fromRBU,ProductType, Quantity } = delivery;

        // Insert into the Receive table
        await pool.request()
            .input('id', sql.Int, id)
            .input('rbu', sql.VarChar, rbu)
			.input('fromRBU', sql.VarChar, fromRBU)
            .input('receiveDate', sql.Date, date)
            .input('productType', sql.VarChar, ProductType)
            .input('quantity', sql.Int, Quantity)
            .query(`
                INSERT INTO dbo.Receive (DeliveryId, RBU,FromRBU, ReceiveDate, ProductType, Quantity) 
                VALUES (@id, @rbu,@fromRBU, @receiveDate, @productType, @quantity)
            `);

        // Send a successful response
        console.log("Delivery received successfully:", { id, rbu, date });
        res.status(200).json({ message: "Delivery received successfully" });

    } catch (error) {
        console.error("Error while processing the delivery: ", error);
        res.status(500).json({ error: "Failed to receive delivery", details: error.message });
    }
});



//addReceiveQuantity Receive Qty


app.post('/addReceiveQuantity', async (req, res) => {
    const { supplierId, rbu, date, mixedQty, mixedPrice, nonQty, nonPrice, amberQty, amberPrice } = req.body;

    if (!supplierId || !rbu || !date) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('supplierId', sql.NVarChar, supplierId)
            .input('rbu', sql.NVarChar, rbu)
            .input('date', sql.Date, date)
            .input('mixedQty', sql.Float, mixedQty)
            .input('mixedPrice', sql.Float, mixedPrice)
            .input('nonQty', sql.Float, nonQty)
            .input('nonPrice', sql.Float, nonPrice)
            .input('amberQty', sql.Float, amberQty)
            .input('amberPrice', sql.Float, amberPrice)
            .query(`INSERT INTO ReceiveQuantity 
                    (SupplierID, RBU, Date, MixedPetQty, MixedPetPrice, NonPetQty, NonPetPrice, AmberQty, AmberPrice) 
                    VALUES (@supplierId, @rbu, @date, @mixedQty, @mixedPrice, @nonQty, @nonPrice, @amberQty, @amberPrice)`);

        res.status(200).json({ status: 'success', message: 'Received quantity added successfully.' });
    } catch (err) {
        console.error('Error adding received quantity:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add received quantity.' });
    }
});

//Test Proto


app.post('/addTestResult', async (req, res) => {
    const { rbu, date, ph, do: doValue, tds, bod, cod, co2, db, pcent } = req.body;

    if (!rbu || !date) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('rbu', sql.NVarChar, rbu)
            .input('date', sql.Date, date)
            .input('ph', sql.Float, ph)
            .input('do', sql.Float, doValue)
            .input('tds', sql.Float, tds)
            .input('bod', sql.Float, bod)
            .input('cod', sql.Float, cod)
            .input('co2', sql.Float, co2)
            .input('db', sql.Float, db)
            .input('pcent', sql.Float, pcent)
            .query(`INSERT INTO TestResults 
                    (RBU, Date, PH, DO, TDS, BOD, COD, CO2, DB, Pcent) 
                    VALUES (@rbu, @date, @ph, @do, @tds, @bod, @cod, @co2, @db, @pcent)`);

        res.status(200).json({ status: 'success', message: 'Test result added successfully.' });
    } catch (err) {
        console.error('Error adding test result:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add test result.' });
    }
});

// GET endpoint for fetching test results
app.get('/getTestResults', async (req, res) => {
    const { startDate, endDate, rbu } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ status: 'error', message: 'Both startDate and endDate are required' });
    }

    try {
        const pool = await poolPromise;
        let query = `SELECT * FROM TestResults 
                    WHERE Date BETWEEN @startDate AND @endDate`;
        
        const request = pool.request()
            .input('startDate', sql.Date, startDate)
            .input('endDate', sql.Date, endDate);

        if (rbu) {
            query += ` AND RBU = @rbu`;
            request.input('rbu', sql.NVarChar, rbu);
        }

        query += ` ORDER BY Date DESC, RBU`;

        const result = await request.query(query);

        res.status(200).json({ status: 'success', data: result.recordset });
    } catch (err) {
        console.error('Error fetching test results:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to fetch test results' });
    }
});

app.get('/hello', async (req, res) => {

    res.status(200).json({ status: 'success', data: "All good"});
});

// Download endpoint for Excel/CSV
app.get('/downloadTestResults', async (req, res) => {
    const { startDate, endDate, format, rbu } = req.query;

    if (!startDate || !endDate || !format) {
        return res.status(400).json({ status: 'error', message: 'Missing required parameters' });
    }

    try {
        const pool = await poolPromise;
        let query = `SELECT * FROM TestResults 
                    WHERE Date BETWEEN @startDate AND @endDate`;
        
        const request = pool.request()
            .input('startDate', sql.Date, startDate)
            .input('endDate', sql.Date, endDate);

        if (rbu) {
            query += ` AND RBU = @rbu`;
            request.input('rbu', sql.NVarChar, rbu);
        }

        query += ` ORDER BY Date DESC, RBU`;

        const result = await request.query(query);

        if (format === 'excel') {
            // Generate Excel
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Test Results');
            
            // Add headers
            worksheet.columns = [
                { header: 'RBU', key: 'RBU', width: 15 },
                { header: 'Date', key: 'Date', width: 12 },
                { header: 'pH', key: 'PH', width: 10 },
                { header: 'DO (mg/L)', key: 'DO', width: 12 },
                { header: 'TDS (mg/L)', key: 'TDS', width: 12 },
                { header: 'BOD (mg/L)', key: 'BOD', width: 12 },
                { header: 'COD (mg/L)', key: 'COD', width: 12 },
                { header: 'CO2 (mg/L)', key: 'CO2', width: 12 },
                { header: 'DB', key: 'DB', width: 10 },
                { header: 'Pcent', key: 'Pcent', width: 10 }
            ];
            
            // Add data with formatted numbers
            result.recordset.forEach(row => {
                worksheet.addRow({
                    ...row,
                    PH: row.PH ? parseFloat(row.PH).toFixed(2) : '',
                    DO: row.DO ? parseFloat(row.DO).toFixed(2) : '',
                    TDS: row.TDS ? parseFloat(row.TDS).toFixed(2) : '',
                    BOD: row.BOD ? parseFloat(row.BOD).toFixed(2) : '',
                    COD: row.COD ? parseFloat(row.COD).toFixed(2) : '',
                    CO2: row.CO2 ? parseFloat(row.CO2).toFixed(2) : '',
                    DB: row.DB ? parseFloat(row.DB).toFixed(2) : '',
                    Pcent: row.Pcent ? parseFloat(row.Pcent).toFixed(2) : ''
                });
            });
            
            // Set response headers
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename=TestProtocol_${startDate}_to_${endDate}${rbu ? '_'+rbu : ''}.xlsx`);
            
            // Send the file
            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            // Generate CSV
            const json2csv = require('json2csv').parse;
            
            // Format numbers for CSV
            const formattedData = result.recordset.map(row => ({
                ...row,
                PH: row.PH ? parseFloat(row.PH).toFixed(2) : '',
                DO: row.DO ? parseFloat(row.DO).toFixed(2) : '',
                TDS: row.TDS ? parseFloat(row.TDS).toFixed(2) : '',
                BOD: row.BOD ? parseFloat(row.BOD).toFixed(2) : '',
                COD: row.COD ? parseFloat(row.COD).toFixed(2) : '',
                CO2: row.CO2 ? parseFloat(row.CO2).toFixed(2) : '',
                DB: row.DB ? parseFloat(row.DB).toFixed(2) : '',
                Pcent: row.Pcent ? parseFloat(row.Pcent).toFixed(2) : '',
                Date: formatDate(row.Date)
            }));
            
            const csv = json2csv(formattedData, {
                fields: ['RBU', 'Date', 'PH', 'DO', 'TDS', 'BOD', 'COD', 'CO2', 'DB', 'Pcent']
            });
            
            // Set response headers
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename=WaterQualityTests_${startDate}_to_${endDate}${rbu ? '_'+rbu : ''}.csv`);
            
            // Send the file
            res.send(csv);
        } else {
            res.status(400).json({ status: 'error', message: 'Invalid format specified' });
        }
    } catch (err) {
        console.error('Error downloading test results:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to download test results' });
    }
});


app.get('/getSupplierDetails/:supplierId', async (req, res) => {
    const { supplierId } = req.params;

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('supplierId', sql.NVarChar, supplierId)
            .query(`
                SELECT Name, Address, Phone, Category
                FROM dbo.Suppliers
                WHERE SupplierID = @supplierId
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Supplier not found.' });
        }

        res.status(200).json({
            status: 'success',
            data: result.recordset[0] // Return the first supplier details
        });
    } catch (err) {
        console.error('Error fetching supplier details:', err.message);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch supplier details.'
        });
    }
});

// Endpoint to add worker data
app.post('/addWorker', async (req, res) => {
    const { 
        rbu, selectedDate, collectorName, collectorPhone, location, gender, disability, 
        training, employmentStatus, workerName, workerPhone, workerAddress, workerAge, 
        plasticQuantity, totalPayment, remarks 
    } = req.body;

    // Check for missing required fields
    if (!rbu || !selectedDate || !collectorName || !collectorPhone || !location || !gender || 
        !disability || !training || !employmentStatus || !workerName || !workerPhone || 
        !workerAddress || workerAge === undefined || plasticQuantity === undefined || 
        totalPayment === undefined) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    try {
        const pool = await poolPromise; // Ensure your database connection is set up

        // Insert worker data into WorkerData table
        await pool.request()
            .input('rbu', sql.NVarChar, rbu)
            .input('selectedDate', sql.Date, selectedDate)
            .input('collectorName', sql.NVarChar, collectorName)
            .input('collectorPhone', sql.NVarChar, collectorPhone)
            .input('location', sql.NVarChar, location)
            .input('gender', sql.NVarChar, gender)
            .input('disability', sql.NVarChar, disability)
            .input('training', sql.NVarChar, training)
            .input('employmentStatus', sql.NVarChar, employmentStatus)
            .input('workerName', sql.NVarChar, workerName)
            .input('workerPhone', sql.NVarChar, workerPhone)
            .input('workerAddress', sql.NVarChar, workerAddress)
            .input('workerAge', sql.Int, workerAge)
            .input('plasticQuantity', sql.Float, plasticQuantity)
            .input('totalPayment', sql.Float, totalPayment)
            .input('remarks', sql.NVarChar, remarks)
            .query(`
                INSERT INTO WorkerData 
                (RBU, SelectedDate, CollectorName, CollectorPhone, Location, Gender, Disability, 
                Training, EmploymentStatus, WorkerName, WorkerPhone, WorkerAddress, WorkerAge, 
                PlasticQuantity, TotalPayment, Remarks) 
                VALUES (@rbu, @selectedDate, @collectorName, @collectorPhone, @location, 
                        @gender, @disability, @training, @employmentStatus, @workerName, 
                        @workerPhone, @workerAddress, @workerAge, @plasticQuantity, 
                        @totalPayment, @remarks)
            `);

       

        res.status(200).json({ status: 'success', message: 'Worker data added successfully.' });
    } catch (err) {
        console.error('Error adding worker data:', err.message);

        // Provide more detailed error response
        if (err.message.includes('Violation of PRIMARY KEY constraint')) {
            return res.status(400).json({ status: 'error', message: 'Worker with this phone number already exists.' });
        }

        res.status(500).json({ status: 'error', message: 'Failed to add worker data.' });
    }
});




// POST route to add picker data
app.post('/addPicker', async (req, res) => {
    const {
        rbu, selectedDate, dataCollectorName, dataCollectorPhone, location, gender, pickerName, pickerPhone,
        pickerAddress, pickerAge, dailyCollection, experience, materialType, workingHours, dailyIncome,
         protectiveGearDetails, healthIssues, healthProblems, challenges, training, trainingDetails, remarks
    } = req.body;

    // Check for missing required fields
    if (!rbu || !selectedDate || !dataCollectorName || !dataCollectorPhone || !location || !gender || 
        !pickerName || !pickerPhone || !pickerAddress || pickerAge === undefined || dailyCollection === undefined || 
        experience === undefined || !materialType || workingHours === undefined || dailyIncome === undefined ||
        !protectiveGearDetails || !healthIssues || !healthProblems || !challenges || !training || 
        !trainingDetails || !remarks) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    try {
        const pool = await poolPromise; // Ensure your database connection is set up

        // Insert data into the PickerData table
        await pool.request()
            .input('rbu', sql.NVarChar, rbu)
            .input('selectedDate', sql.Date, selectedDate)
            .input('dataCollectorName', sql.NVarChar, dataCollectorName)
            .input('dataCollectorPhone', sql.NVarChar, dataCollectorPhone)
            .input('location', sql.NVarChar, location)
            .input('gender', sql.NVarChar, gender)
            .input('pickerName', sql.NVarChar, pickerName)
            .input('pickerPhone', sql.NVarChar, pickerPhone)
            .input('pickerAddress', sql.NVarChar, pickerAddress)
            .input('pickerAge', sql.Int, pickerAge)
            .input('dailyCollection', sql.Float, dailyCollection)
            .input('experience', sql.Float, experience)
            .input('materialType', sql.NVarChar, materialType)
            .input('workingHours', sql.Int, workingHours)
            .input('dailyIncome', sql.Float, dailyIncome)
            .input('protectiveGearDetails', sql.NVarChar, protectiveGearDetails)
            .input('healthIssues', sql.NVarChar, healthIssues)
            .input('healthProblems', sql.NVarChar, healthProblems)
            .input('challenges', sql.NVarChar, challenges)
            .input('training', sql.NVarChar, training)
            .input('trainingDetails', sql.NVarChar, trainingDetails)
            .input('remarks', sql.NVarChar, remarks)
            .query(`
                INSERT INTO PickerData 
                (RBU, SelectedDate, DataCollectorName, DataCollectorPhone, Location, Gender, PickerName, PickerPhone, 
                PickerAddress, PickerAge, DailyCollection, Experience, MaterialType, WorkingHours, DailyIncome, 
                ProtectiveGearDetails, HealthIssues, HealthProblems, Challenges, Training, TrainingDetails, Remarks) 
                VALUES 
                (@rbu, @selectedDate, @dataCollectorName, @dataCollectorPhone, @location, @gender, @pickerName, 
                @pickerPhone, @pickerAddress, @pickerAge, @dailyCollection, @experience, @materialType, 
                @workingHours, @dailyIncome, @protectiveGearDetails, @healthIssues, 
                @healthProblems, @challenges, @training, @trainingDetails, @remarks)
            `);

 // Insert worker phone into PaymentRecords table with initial amountPaid as 0
        await pool.request()
            .input('pickerPhone', sql.NVarChar, pickerPhone)
            .query(`
                INSERT INTO PaymentRecords (pickerPhone, amountPaid, paymentDate)
                VALUES (@pickerPhone, 0, GETDATE())
            `);




        // Send success response
        res.status(200).json({ status: 'success', message: 'Picker data added successfully.' });
    } catch (err) {
        console.error('Error adding picker data:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add picker data.' });
    }
});


// Endpoint to save scanned QR data
app.post('/saveScannedData', async (req, res) => {
    const { data } = req.body;

    if (!data) {
        return res.status(400).send({ status: 'fail', message: 'Data is required.' });
    }

    try {
        // Connect to the database
        const pool = await sql.connect();

        // Insert data into your table
        const result = await pool.request()
            .input('data', sql.VarChar, data)
            .query('INSERT INTO ScannedData (Data) VALUES (@data)');

        if (result.rowsAffected[0] > 0) {
            // Data inserted successfully
            res.status(200).send({ status: 'success', message: 'Data saved successfully.' });
        } else {
            // Data insertion failed
            res.status(500).send({ status: 'fail', message: 'Data could not be saved.' });
        }
    } catch (err) {
        console.error('Database error:', err);
        res.status(500).send({ status: 'fail', message: 'Failed to save data.' });
    }
});

// POST route to add Bhangari data
app.post('/addBhangari', async (req, res) => {
    const {
        rbu, selectedDate, dataCollectorName, dataCollectorPhone,location, gisLocation, bhangariName, category, bhangariLocation, ownerName,
        gender, phoneNumber, contactAddress, maleWorkers, femaleWorkers, othersWorkers,
        maleIWPs, femaleIWPs, othersIWPs, purchasePriceMixed, purchasePricePET, otherCosting,
        sellingPriceMixed, sellingPricePET, netProfit, monthlyPlasticPET, monthlyPlasticHDPE,
        monthlyPlasticLDPE, monthlyPlasticOthers, orgType, tradeLicence, tinNumber,
        bankAccount, nagadNumber, yearsInBusiness, frequentCustomerName, customerDistance,
        paymentSupplier, transportation, paymentCustomer, remarks
    } = req.body;

    // Check for missing required fields
    if (!rbu || !selectedDate || !dataCollectorName || !dataCollectorPhone || !location || !gisLocation || !bhangariName || !category || !bhangariLocation || !ownerName ||
        !gender || !phoneNumber || purchasePriceMixed === undefined || purchasePricePET === undefined ||
        sellingPriceMixed === undefined || sellingPricePET === undefined || netProfit === undefined ||
        monthlyPlasticPET === undefined || monthlyPlasticHDPE === undefined || monthlyPlasticLDPE === undefined ||
        monthlyPlasticOthers === undefined || !orgType || tradeLicence === undefined || tinNumber === undefined ||
        bankAccount === undefined || yearsInBusiness === undefined || customerDistance === undefined ||
        !paymentSupplier || !transportation || !paymentCustomer) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    try {
        const pool = await poolPromise; // Get database connection

        // Insert data into the BhangariData table
        await pool.request()
            .input('rbu', sql.NVarChar, rbu)
			.input('selectedDate', sql.Date, selectedDate)
            .input('dataCollectorName', sql.NVarChar, dataCollectorName)
            .input('dataCollectorPhone', sql.NVarChar, dataCollectorPhone)
            .input('location', sql.NVarChar, location)
            .input('gisLocation', sql.NVarChar, gisLocation)
            .input('bhangariName', sql.NVarChar, bhangariName)
            .input('category', sql.NVarChar, category)
            .input('bhangariLocation', sql.NVarChar, bhangariLocation)
            .input('ownerName', sql.NVarChar, ownerName)
            .input('gender', sql.NVarChar, gender)
            .input('phoneNumber', sql.NVarChar, phoneNumber)
            .input('contactAddress', sql.NVarChar, contactAddress)
            .input('maleWorkers', sql.Int, maleWorkers)
            .input('femaleWorkers', sql.Int, femaleWorkers)
            .input('othersWorkers', sql.Int, othersWorkers)
            .input('maleIWPs', sql.Int, maleIWPs)
            .input('femaleIWPs', sql.Int, femaleIWPs)
            .input('othersIWPs', sql.Int, othersIWPs)
            .input('purchasePriceMixed', sql.Float, purchasePriceMixed)
            .input('purchasePricePET', sql.Float, purchasePricePET)
            .input('otherCosting', sql.Float, otherCosting)
            .input('sellingPriceMixed', sql.Float, sellingPriceMixed)
            .input('sellingPricePET', sql.Float, sellingPricePET)
            .input('netProfit', sql.Float, netProfit)
            .input('monthlyPlasticPET', sql.Float, monthlyPlasticPET)
            .input('monthlyPlasticHDPE', sql.Float, monthlyPlasticHDPE)
            .input('monthlyPlasticLDPE', sql.Float, monthlyPlasticLDPE)
            .input('monthlyPlasticOthers', sql.Float, monthlyPlasticOthers)
            .input('orgType', sql.NVarChar, orgType)
            .input('tradeLicence', sql.NVarChar, tradeLicence)
            .input('tinNumber', sql.NVarChar, tinNumber)
            .input('bankAccount', sql.NVarChar, bankAccount)
            .input('nagadNumber', sql.NVarChar, nagadNumber)
            .input('yearsInBusiness', sql.Int, yearsInBusiness)
            .input('frequentCustomerName', sql.NVarChar, frequentCustomerName)
            .input('customerDistance', sql.Float, customerDistance)
            .input('paymentSupplier', sql.NVarChar, paymentSupplier)
            .input('transportation', sql.NVarChar, transportation)
            .input('paymentCustomer', sql.NVarChar, paymentCustomer)
            .input('remarks', sql.NVarChar, remarks)
            .query(`INSERT INTO BhangariData (RBU, SelectedDate, DataCollectorName, DataCollectorPhone,Location, GISLocation, BhangariName, Category, BhangariLocation, OwnerName, Gender, 
                PhoneNumber, ContactAddress, MaleWorkers, FemaleWorkers, OthersWorkers, MaleIWPs, FemaleIWPs, OthersIWPs, 
                PurchasePriceMixed, PurchasePricePET, OtherCosting, SellingPriceMixed, SellingPricePET, NetProfit, 
                MonthlyPlasticPET, MonthlyPlasticHDPE, MonthlyPlasticLDPE, MonthlyPlasticOthers, OrgType, 
                TradeLicence, TinNumber, BankAccount, NagadNumber, YearsInBusiness, FrequentCustomerName, 
                CustomerDistance, PaymentSupplier, Transportation, PaymentCustomer, Remarks) 
                VALUES (@rbu,@selectedDate, @dataCollectorName, @dataCollectorPhone, @location, @gisLocation, @bhangariName, @category, @bhangariLocation, @ownerName, @gender, 
                @phoneNumber, @contactAddress, @maleWorkers, @femaleWorkers, @othersWorkers, @maleIWPs, @femaleIWPs, 
                @othersIWPs, @purchasePriceMixed, @purchasePricePET, @otherCosting, @sellingPriceMixed, @sellingPricePET, 
                @netProfit, @monthlyPlasticPET, @monthlyPlasticHDPE, @monthlyPlasticLDPE, @monthlyPlasticOthers, 
                @orgType, @tradeLicence, @tinNumber, @bankAccount, @nagadNumber, @yearsInBusiness, 
                @frequentCustomerName, @customerDistance, @paymentSupplier, @transportation, 
                @paymentCustomer, @remarks)`);

        res.status(200).json({ status: 'success', message: 'Bhangari data added successfully.' });
    } catch (err) {
        console.error('Error adding Bhangari data:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add Bhangari data.' });
    }
	});


// Add inventory
app.post('/addInventory', async (req, res) => {
    const { warehouseName,selectedDate, location, itemName, category, itemDetails, qty, value } = req.body;

    // Validate input
    if (!warehouseName || !selectedDate || !location || !itemName || !category || !itemDetails || qty == null || value == null) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('warehouseName', sql.NVarChar, warehouseName)
			.input('selectedDate', sql.Date, selectedDate)
            .input('location', sql.NVarChar, location)
            .input('itemName', sql.NVarChar, itemName)
            .input('category', sql.NVarChar, category)
            .input('itemDetails', sql.NVarChar, itemDetails)
            .input('qty', sql.Int, qty)
            .input('value', sql.Decimal(18, 2), value)
            .query(`INSERT INTO Inventory 
                    (warehouse_name, selectedDate,location, item_name, category, item_details, quantity, value) 
                    VALUES (@warehouseName,@SelectedDate, @location, @itemName, @category, @itemDetails, @qty, @value)`);

        res.status(200).json({ status: 'success', message: 'Inventory added successfully.' });
    } catch (err) {
        console.error('Error adding inventory:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add inventory.' });
    }
});


// Add Item
app.post('/addItem', async (req, res) => {
    const { itemName, itemSize, itemDetails } = req.body;

    // Validate input
    if (!itemName || !itemSize || !itemDetails) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('itemName', sql.NVarChar, itemName)
            .input('itemSize', sql.NVarChar, itemSize)
            .input('itemDetails', sql.NVarChar, itemDetails)
            .query(`
                INSERT INTO Items (item_name, item_size, item_details) 
                VALUES (@itemName, @itemSize, @itemDetails)`);

        res.status(200).json({ status: 'success', message: 'Item added successfully.' });
    } catch (err) {
        console.error('Error adding item:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add item.' });
    }
});


// Example: Server-side Node.js code
// Fetch Items
app.get('/getItems', async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query('SELECT item_name, item_details FROM Items');
        
        // Prepare the items to send as JSON response
        const items = result.recordset.map(item => ({
            item_name: item.item_name,   // Ensure the column name matches your DB schema
            item_details: item.item_details // Fetch item details as well
        }));

        // Send the items as JSON
        res.status(200).json(items);

    } catch (err) {
        console.error('Error fetching items:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to fetch items.' });
    }
});


// TotalQuantityReceived Code

app.get("/getTotalQuantityReceived", async (req, res) => {
    const { startDate, endDate } = req.query;

    // Log the received dates for debugging
    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    // Check if startDate or endDate is missing
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        // SQL query to fetch the total quantity received
        const result = await sql.query(`
            SELECT SUM(MixedPetQty + NonPetQty + AmberQty) AS total_qty
            FROM ReceiveQuantity
            WHERE CONVERT(DATE, Date, 105) BETWEEN '${startDate}' AND '${endDate}'
        `);

        // Log the result to verify the query
        console.log("Query result:", result.recordset[0]);

        // Return the total_qty in the response
        res.json({ total_qty: result.recordset[0].total_qty || 0 });
    } catch (err) {
        console.error("Error fetching total quantity received:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// TotalQuantityReceived RBU wise Code

app.get("/getTotalQuantityReceivedRBU", async (req, res) => {
    const { startDate, endDate } = req.query;

    // Log the received dates for debugging
    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    // Check if startDate or endDate is missing
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        // SQL query to fetch the total quantity received for each RBU
        const result = await sql.query(`
            SELECT RBU, SUM(MixedPetQty + NonPetQty + AmberQty) AS total_qty
            FROM ReceiveQuantity
            WHERE CONVERT(DATE, Date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY RBU
        `);

        // Check if there are results
        if (result.recordset.length > 0) {
            // Return the result as an array of objects
            res.json({ data: result.recordset });
        } else {
            // If no results, send a message
            res.json({ data: [] });
        }
    } catch (err) {
        console.error("Error fetching total quantity received:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

app.get("/getTotalQuantityAndValueReceivedRBU", async (req, res) => {
    const { startDate, endDate } = req.query;

    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT 
                RBU, 
                SUM(MixedPetQty) AS total_mixed_qty,
                SUM(MixedPetQty * MixedPetPrice) AS total_mixed_value,
                SUM(NonPetQty) AS total_non_qty,
                SUM(NonPetQty * NonPetPrice) AS total_non_value,
                SUM(AmberQty) AS total_amber_qty,
                SUM(AmberQty * AmberPrice) AS total_amber_value
            FROM ReceiveQuantity
            WHERE CONVERT(DATE, Date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY RBU
        `);

        if (result.recordset.length > 0) {
            res.json({ data: result.recordset });
        } else {
            res.json({ data: [] });
        }
    } catch (err) {
        console.error("Error fetching total quantity and value:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



// TotalPayment

app.get("/getTotalPayment", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
						SELECT 
				SUM((MixedPetQty * MixedPetPrice) + (NonPetQty * NonPetPrice) + (AmberQty * AmberPrice)) AS total_payment
			FROM ReceiveQuantity
			WHERE CONVERT(DATE, Date, 105) BETWEEN '${startDate}' AND '${endDate}'

        `);

        res.json({ total_payment: result.recordset[0].total_payment || 0 });
    } catch (err) {
        console.error("Error fetching total payment:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// Total Supplier

app.get("/getTotalSuppliers", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT COUNT(DISTINCT SupplierId) AS total_suppliers
            FROM ReceiveQuantity 
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
        `);

        res.json({ total_suppliers: result.recordset[0].total_suppliers || 0 });
    } catch (err) {
        console.error("Error fetching total suppliers:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

//APi Supplieri id auto

app.get("/getLastSupplierId", async (req, res) => {
    let prefix = req.query.prefix;
    if (!prefix) {
        return res.status(400).send("Prefix required");
    }

    try {
        if (!poolPromise) {
            console.error("Database connection is not initialized");
            return res.status(500).send("Database connection error");
        }

        let pool = await poolPromise;
        let query = `
            SELECT TOP 1 SupplierId 
            FROM suppliers  
            WHERE SupplierId LIKE '${prefix}-%' 
            ORDER BY CAST(RIGHT(SupplierId, LEN(SupplierId) - CHARINDEX('-', SupplierId)) AS INT) DESC
        `;

        let result = await pool.request().query(query);

        if (result.recordset.length === 0) {
            console.log("No SupplierId found, returning default.");
            return res.send(`${prefix}-01`);
        }

        let lastId = result.recordset[0].SupplierId;
        console.log("Last ID:", lastId);

        let parts = lastId.split("-");
        let nextNumber = parseInt(parts[1]) + 1;
        let nextId = `${prefix}-${nextNumber.toString().padStart(2, '0')}`;
        console.log("Next ID:", nextId);
        res.send(nextId);

    } catch (err) {
        console.error("Query Error:", err);
        res.status(500).send("Database query failed");
    }
});










// Total Supplier by rbu

app.get("/getTotalSuppliersByRBU", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT RBU, COUNT(DISTINCT SupplierId) AS total_suppliers
            FROM suppliers
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY RBU
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching total suppliers by RBU:", err);
        res.status(500).json({ error: "Database query error" });
    }
});
// Total Supplier list by rbu

app.get("/getTotalSuppliersListByRBU", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT RBU, Name, SupplierId, Address, Phone, Category
            FROM suppliers
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            ORDER BY RBU
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching total suppliers list by RBU:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// Total Supplier list by category

app.get("/getTotalSuppliersByCategory", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT Category, COUNT(DISTINCT SupplierId) AS total_suppliers
            FROM suppliers
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY Category
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching total suppliers by Category:", err);
        res.status(500).json({ error: "Database query error" });
    }
});







// TotalDelivery

app.get("/getTotalDelivery", async (req, res) => {
    const { startDate, endDate } = req.query;

    // Validate if startDate and endDate are provided
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        // SQL query to fetch total delivery for the provided date range
        const result = await sql.query(`
            SELECT SUM(quantity) AS total_delivery
            FROM delivery
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
        `);

        // Send the result as a JSON response
        res.json({ total_delivery: result.recordset[0].total_delivery || 0 });
    } catch (err) {
        // Log and send error message if the query fails
        console.error("Error fetching total delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// TotalDelivery RBU Wise

app.get("/getRBUWiseDelivery", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT fromrbu, SUM(quantity) AS total_delivery
            FROM delivery
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY fromRBU
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching RBU-wise delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// Get RBU wise bpcl factory recv

app.get("/getRBUWiseReceiveFactory", async (req, res) => {
    const { startDate, endDate } = req.query;

   

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT fromRBU, ProductType, SUM(Quantity) AS total_received
            FROM Receive
            WHERE CONVERT(DATE, ReceiveDate, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY fromRBU, ProductType
      `);

        console.log("Database result:", result.recordset); // Log the database result

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching RBU-wise receive data:", err);
        res.status(500).json({ error: "Database query error" });
    }
});




// Get RBU-Wise Received and Delivery
app.get("/getRBUWiseReceivedAndDelivery", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT 
                rbu_table.rbu AS rbu, 
                ISNULL(SUM(received_data.total_received), 0) AS total_received,
                ISNULL(SUM(delivery_data.total_delivery), 0) AS total_delivery
            FROM (
                -- Get distinct RBUs from both ReceiveQuantity and delivery
                SELECT DISTINCT rbu FROM ReceiveQuantity
                UNION
                SELECT DISTINCT fromrbu AS rbu FROM delivery
            ) rbu_table

            -- Aggregate ReceiveQuantity data first
            LEFT JOIN (
                SELECT 
                    rbu, 
                    SUM(MixedPetQty + NonPetQty + AmberQty) AS total_received
                FROM ReceiveQuantity
                WHERE CONVERT(DATE, date, 120) BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY rbu
            ) received_data 
                ON rbu_table.rbu = received_data.rbu

            -- Aggregate delivery data first
            LEFT JOIN (
                SELECT 
                    fromrbu AS rbu, 
                    SUM(quantity) AS total_delivery
                FROM delivery
                WHERE CONVERT(DATE, date, 120) BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY fromrbu
            ) delivery_data 
                ON rbu_table.rbu = delivery_data.rbu

            GROUP BY rbu_table.rbu;
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching RBU-wise received and delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



//Get Total Quantity for CoxBazar

app.get("/getTotalQuantityForCoxBazar", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT SUM(MixedPetQty + NonPetQty + AmberQty)*40 AS total_qty
            FROM ReceiveQuantity
            WHERE rbu = 'Coxbazar'
            AND CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
        `);

        res.json({ total_qty: result.recordset[0].total_qty || 0 });
    } catch (err) {
        console.error("Error fetching total quantity for CoxBazar:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// Report Code

app.get("/getRBUWiseWorker", async (req, res) => {
    const { startDate, endDate } = req.query;
    try {
        const result = await sql.query(`
            SELECT rbu, workerName AS name, id, plasticQuantity 
            FROM WorkerData 
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY rbu, id, workerName, plasticQuantity

            UNION ALL

            SELECT RBU, PickerName AS name, ID, DailyCollection AS plasticQuantity
            FROM PickerData 
            WHERE SelectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY RBU, ID, PickerName, DailyCollection;
        `);
        res.json({ data: result.recordset });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error fetching RBU wise report" });
    }
});

//Get Worker & Picker Wise Plastic Processed Quantity

app.get("/getWorkerWisePlasticProcessQty", async (req, res) => {
    const { startDate, endDate } = req.query;
    try {
        const result = await sql.query(`
            SELECT id, workerName AS name, SUM(plasticQuantity) AS plasticQuantity 
            FROM WorkerData 
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY id, workerName

            UNION ALL

            SELECT ID, PickerName AS name, SUM(DailyCollection) AS plasticQuantity
            FROM PickerData 
            WHERE SelectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY ID, PickerName;
        `);
        res.json({ data: result.recordset });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error fetching worker plastic process quantity" });
    }
});

//Get Payment Summary



app.get("/getPaymentSummary", async (req, res) => {
    const { startDate, endDate } = req.query;
    try {
        const result = await sql.query(`
            SELECT rbu, SUM(totalPayment) AS totalPayment 
            FROM WorkerData 
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY rbu

            
        `);
        res.json({ data: result.recordset });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error fetching payment summary" });
    }
});

//Gender Summary by total
app.get("/getWorkerGenderSummary", async (req, res) => {
    const { startDate, endDate } = req.query;
    try {
        const result = await sql.query(`
            SELECT gender, SUM(count) AS total_count
            FROM (
                SELECT gender, COUNT(*) AS count
                FROM WorkerData 
                WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY gender

                UNION ALL

                SELECT Gender, COUNT(*) AS count
                FROM PickerData 
                WHERE SelectedDate BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY Gender
            ) AS combined
            GROUP BY gender;
        `);
        
        res.json({ data: result.recordset });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error fetching worker gender summary" });
    }
});

// Gender Summary by RBU
app.get("/getWorkerGenderSummaryRBU", async (req, res) => {
    const { startDate, endDate } = req.query;
    try {
        const result = await sql.query(`
            SELECT gender, rbu, SUM(count) AS total_count
            FROM (
                SELECT gender, rbu, COUNT(*) AS count
                FROM WorkerData 
                WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY gender, rbu

                UNION ALL

                SELECT Gender AS gender, RBU AS rbu, COUNT(*) AS count
                FROM PickerData 
                WHERE SelectedDate BETWEEN '${startDate}' AND '${endDate}'
                GROUP BY Gender, RBU
            ) AS combined
            GROUP BY gender, rbu;
        `);
        
        res.json({ data: result.recordset });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Error fetching worker gender summary by RBU" });
    }
});


// TotalDelivery productType Wise

app.get("/getProductTypeDelivery", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT productType, SUM(quantity) AS total_delivery
            FROM delivery
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY productType
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching productType delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// TotalDelivery RBU & productType Wise

app.get("/getRBUProductTypeDelivery", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT fromRBU, productType, SUM(quantity) AS total_delivery
            FROM delivery
            WHERE CONVERT(DATE, date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY fromRBU, productType
        `);

        // Log the result to verify the response
        console.log(result.recordset); // Log for debugging

        // Return the correct format
        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching fromRBU productType delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// Warehouse-wise Inventory Report
app.get("/getWarehouseReport", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT warehouse_name, SUM(quantity) AS total_quantity, SUM(value) AS total_value
            FROM Inventory
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY warehouse_name
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching warehouse report:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// Category-wise Inventory Report
app.get("/getCategoryReport", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT category, SUM(quantity) AS total_quantity, SUM(value) AS total_value
            FROM Inventory
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY category
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching category report:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

// Warehouse & Category-wise Inventory Report
app.get("/getWarehouseCategoryReport", async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query(`
            SELECT warehouse_name, category, SUM(quantity) AS total_quantity, SUM(value) AS total_value
            FROM Inventory
            WHERE selectedDate BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY warehouse_name, category
        `);

        res.json({ data: result.recordset });
    } catch (err) {
        console.error("Error fetching warehouse-category report:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// Submit Complaint API


app.post("/submit-complaint", async (req, res) => {
    try {
        const { name, email, phone, message } = req.body;

        if (!name || !email || !phone || !message) {
            return res.status(400).json({ error: "⚠️ All fields are required." });
        }

        // Ensure database connection is established
        if (!poolPromise) {
            return res.status(500).json({ error: "❌ Database connection not initialized." });
        }

        // Insert into database
        const pool = await poolPromise;
        const result = await pool
            .request()
            .input("name", sql.NVarChar, name)
            .input("email", sql.NVarChar, email)
            .input("phone", sql.NVarChar, phone)
            .input("message", sql.NVarChar, message)
            .query("INSERT INTO complaints (name, email, phone, message) VALUES (@name, @email, @phone, @message)");

        res.json({ success: true, message: "✅ Complaint submitted successfully!" });
    } catch (error) {
        console.error("❌ Server error:", error.message);
        res.status(500).json({ error: "Server error: " + error.message });
    }
});



/** 
 * 1. Get Latest Rate API 
 * This will return the most recent rate per kg
 */
app.get('/getRate', async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT TOP 1 RatePerKg FROM RateConfig ORDER BY EffectiveDate DESC
        `);

        if (result.recordset.length > 0) {
            res.json({ status: 'success', rate: result.recordset[0].RatePerKg });
        } else {
            res.json({ status: 'error', message: 'No rate found' });
        }
    } catch (err) {
        console.error('Error fetching rate:', err);
        res.status(500).json({ status: 'error', message: 'Failed to fetch rate.' });
    }
});

/**
 * 2. Update Rate API 
 * Allows admin to change the rate dynamically
 */
app.post('/updateRate', async (req, res) => {
    const { newRate } = req.body;

    if (!newRate || isNaN(newRate)) {
        return res.status(400).json({ status: 'error', message: 'Valid new rate is required.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('newRate', sql.Float, newRate)
            .query(`INSERT INTO RateConfig (RatePerKg) VALUES (@newRate)`);

        res.json({ status: 'success', message: 'Rate updated successfully.' });
    } catch (err) {
        console.error('Error updating rate:', err);
        res.status(500).json({ status: 'error', message: 'Failed to update rate.' });
    }
});


 //3. Get Worker Payment Calculation API
 
 app.get('/pickerPayments', async (req, res) => {
    try {
        const pool = await poolPromise;

        // Get latest rate
        const rateResult = await pool.request().query(`
            SELECT TOP 1 RatePerKg FROM RateConfig ORDER BY EffectiveDate DESC
        `);
        
        const ratePerKg = rateResult.recordset.length > 0 ? rateResult.recordset[0].RatePerKg : 50; // Default 50 if empty

        console.log("Rate Per Kg:", ratePerKg); // Debugging log

        // Get picker payment details
        const result = await pool.request()
            .input('ratePerKg', sql.Decimal(10,2), ratePerKg)
            .query(`
               SELECT 
                    PickerPhone,
                    MIN(PickerName) AS PickerName, -- Use MIN to select the first name
                    SUM(COALESCE(DailyCollection, 0)) AS totalCollected, 
                    (SUM(COALESCE(DailyCollection, 0)) * @ratePerKg) AS totalAmount,
                    (SUM(COALESCE(DailyCollection, 0)) * @ratePerKg - 
                    COALESCE((SELECT SUM(amountPaid) FROM PaymentRecords WHERE pickerPhone = PickerData.PickerPhone), 0)) AS remainingAmount
                FROM PickerData
                GROUP BY PickerPhone -- Group by phone number only
            `);

        console.log("SQL Query Result:", result.recordset); // Debugging log

        if (result.recordset.length === 0) {
            return res.status(404).json({ status: 'error', message: 'No picker payment data found.' });
        }

        res.json({
            status: 'success',
            rate: ratePerKg,
            data: result.recordset
        });

    } catch (err) {
        console.error('Error fetching picker payments:', err.stack);
        res.status(500).json({ status: 'error', message: 'Failed to fetch picker payment data.' });
    }
});

/**
 * 4. Worker Payment API (Mark Payment Done)
 * Once payment is made, update the record
 */
app.post('/markPayment', async (req, res) => {
    const { phone, amountPaid } = req.body; // Only use phone number for payment tracking

    // Validate input
    if (!phone || !amountPaid || isNaN(amountPaid)) {
        return res.status(400).json({ status: "failed", message: "Invalid input. Phone and amountPaid are required, and amountPaid must be a number." });
    }

    try {
        const pool = await poolPromise;

        // Step 1: Fetch the latest ratePerKg from RateConfig
        const rateResult = await pool.request().query(`
            SELECT TOP 1 RatePerKg FROM RateConfig ORDER BY EffectiveDate DESC
        `);
        const ratePerKg = rateResult.recordset.length > 0 ? rateResult.recordset[0].RatePerKg : 50; // Default to 50 if no rate is found

        console.log("Fetched ratePerKg:", ratePerKg); // Debugging log

        // Step 2: Fetch the remaining balance for the worker (based on phone number only)
        const remainingBalanceQuery = `
    SELECT 
        (SUM(COALESCE(DailyCollection, 0)) * @ratePerKg - 
        COALESCE(
            (SELECT MAX(amountPaid) 
             FROM PaymentRecords 
             WHERE PickerPhone = @phone), 0)
        ) AS remainingAmount
    FROM PickerData
    WHERE pickerPhone = @phone
    GROUP BY pickerPhone
`;


        const remainingBalanceResult = await pool.request()
            .input('phone', sql.NVarChar, phone)
            .input('ratePerKg', sql.Decimal(10, 2), ratePerKg)
            .query(remainingBalanceQuery);

        console.log("Remaining balance result:", remainingBalanceResult.recordset); // Debugging log

        // Check if the worker exists
        if (remainingBalanceResult.recordset.length === 0) {
            return res.status(400).json({ status: "failed", message: "Worker not found in WorkerData." });
        }

        const remainingBalance = remainingBalanceResult.recordset[0].remainingAmount;

        console.log("Remaining balance:", remainingBalance); // Debugging log
        console.log("Amount to be paid:", amountPaid); // Debugging log

        // Step 3: Validate if the amountPaid exceeds the remaining balance
        if (amountPaid > remainingBalance) {
            console.log("Payment exceeds remaining balance. Validation failed."); // Debugging log
            return res.status(400).json({ 
                status: "failed", 
                message: `Payment exceeds remaining balance. Remaining balance: ${remainingBalance}` 
            });
        }

        // Step 4: Update the PaymentRecords table (only if validation passes)
        const updateQuery = `
            WITH cte AS (
    SELECT TOP 1 * 
    FROM PaymentRecords 
    WHERE pickerPhone = @phone 
    ORDER BY paymentDate DESC
)
UPDATE cte
SET amountPaid = amountPaid + @amountPaid;

        `;

        const result = await pool.request()
            .input('phone', sql.NVarChar, phone)
            .input('amountPaid', sql.Decimal(10, 2), amountPaid)
            .query(updateQuery);

        console.log("Update result:", result); // Debugging log

        // Check if the update was successful
        if (result.rowsAffected[0] > 0) {
            res.json({ status: "success", message: "Payment marked as paid successfully." });
        } else {
            res.status(400).json({ status: "failed", message: "Worker phone not found in PaymentRecords." });
        }
    } catch (error) {
        console.error("Database Error in /markPayment:", error);

        // Provide detailed error response
        if (error.message.includes("Violation of PRIMARY KEY constraint")) {
            return res.status(400).json({ status: "failed", message: "Duplicate payment record." });
        }

        res.status(500).json({ status: "failed", message: "Server error. Failed to mark payment as paid." });
    }
});

app.get('/api/report', async (req, res) => {
    const { start, end, type } = req.query;

    if (!start || !end) {
        return res.status(400).json({ error: "Missing start or end date" });
    }

    console.log(`Received request: start=${start}, end=${end}, type=${type}`);

    let query = "";
    try {
        if (type === "month-wise-receive") {
            query = `
                SELECT FORMAT(Date, 'yyyy-MM') AS month, 
                       SUM(MixedPetQty + NonPetQty + AmberQty) AS total_quantity
                FROM ReceiveQuantity 
                WHERE Date BETWEEN @start AND @end 
                GROUP BY FORMAT(Date, 'yyyy-MM')
                ORDER BY month ASC
            `;
        } else if (type === "month-wise-delivery") {
            query = `
                SELECT FORMAT(Date, 'yyyy-MM') AS month, 
                       SUM(quantity) AS total_quantity 
                FROM Delivery 
                WHERE Date BETWEEN @start AND @end 
                GROUP BY FORMAT(Date, 'yyyy-MM')
                ORDER BY month ASC
            `;
        } else {
            return res.status(400).json({ error: "Invalid report type" });
        }

        console.log(`Executing Query: ${query}`);

        
    } catch (err) {
        console.error("Error fetching report:", err);
        res.status(500).json({ error: "Database query error", details: err.message });
    }
});

app.get("/getMonthReceived", async (req, res) => {
    const { startDate, endDate } = req.query;

    // Log the received dates for debugging
    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    // Check if startDate or endDate is missing
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        // SQL query to fetch the total quantity received for each RBU
        const result = await sql.query(`
           SELECT FORMAT(Date, 'yyyy-MM') AS month, 
                       SUM(MixedPetQty + NonPetQty + AmberQty) AS total_quantity
                FROM ReceiveQuantity 
                WHERE Date BETWEEN @start AND @end 
                GROUP BY FORMAT(Date, 'yyyy-MM')
                ORDER BY month ASC
        `);

        // Check if there are results
        if (result.recordset.length > 0) {
            // Return the result as an array of objects
            res.json({ data: result.recordset });
        } else {
            // If no results, send a message
            res.json({ data: [] });
        }
    } catch (err) {
        console.error("Error fetching monthly received:", err);
        res.status(500).json({ error: "Database query error" });
    }
});
app.get('/api/dashboard', async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        // Log the received query parameters
        console.log(`Received API request: startDate=${startDate}, endDate=${endDate}`);

        // Check if the required query parameters are provided
        if (!startDate || !endDate) {
            console.error("Missing startDate or endDate");
            return res.status(400).json({ error: "Missing startDate or endDate" });
        }

        // Format the dates
        const formattedStartDate = new Date(startDate).toISOString().split('T')[0];
        const formattedEndDate = new Date(endDate).toISOString().split('T')[0];

        // Log formatted dates
        console.log("Formatted Start Date:", formattedStartDate);
        console.log("Formatted End Date:", formattedEndDate);

        // Query to get total received quantity
        const receivedQuery = `
            SELECT SUM(MixedPetQty + NonPetQty + AmberQty) AS totalReceived 
            FROM ReceiveQuantity 
            WHERE Date BETWEEN @startDate AND @endDate
        `;
        
        // Query to get total delivery quantity
        const deliveryQuery = `
            SELECT SUM(quantity) AS totalDelivery 
            FROM Delivery 
            WHERE date BETWEEN @startDate AND @endDate
        `;
        
        // Query to get total suppliers
        const supplierQuery = `
            SELECT COUNT(DISTINCT SupplierID) AS totalSuppliers 
            FROM ReceiveQuantity 
            WHERE Date BETWEEN @startDate AND @endDate
        `;
		
		// Query to get total Bhangari owner
        const bhangariQuery = `
            SELECT COUNT(DISTINCT s.SupplierID) AS bhangariOwnerCount
			FROM Suppliers s
			JOIN ReceiveQuantity r ON s.SupplierID = r.SupplierID
			WHERE s.Category = 'Bhangari Owner'
			  AND r.Date BETWEEN @startDate AND @endDate

        `;
		
		// Query to get total Waste Picker

        const pickerQuery = `
            SELECT COUNT(DISTINCT s.SupplierID) AS wastepickerCount
			FROM Suppliers s
			JOIN ReceiveQuantity r ON s.SupplierID = r.SupplierID
			WHERE s.Category = 'Waste Picker'
			  AND r.Date BETWEEN @startDate AND @endDate

        `;
		
		// Query to get total Others
        const othersQuery = `
            SELECT COUNT(DISTINCT s.SupplierID) AS othersCount
			FROM Suppliers s
			JOIN ReceiveQuantity r ON s.SupplierID = r.SupplierID
			WHERE s.Category = 'Others'
			  AND r.Date BETWEEN @startDate AND @endDate

        `;
		// Query to get total IWP
        const iwpQuery = `
            SELECT COUNT(DISTINCT s.SupplierID) AS iwpCount
			FROM Suppliers s
			JOIN ReceiveQuantity r ON s.SupplierID = r.SupplierID
			WHERE s.Category = 'IWP'
			  AND r.Date BETWEEN @startDate AND @endDate

        `;
       // Query to get total suppliers
        const marineQuery = `
            SELECT SUM(MixedPetQty + NonPetQty + AmberQty) AS total_qty
            FROM ReceiveQuantity
            WHERE rbu = 'Coxbazar'
            AND Date BETWEEN @startDate AND @endDate
        `;
        // Query to get total received and delivered quantities month-wise
        const monthlyDataQuery = `
             SELECT 
					FORMAT(MonthDate, 'MMM-yy') AS month,
					SUM(MixedPetQty + NonPetQty + AmberQty) AS totalReceived,
					ISNULL((SELECT SUM(quantity) 
							FROM Delivery 
							WHERE FORMAT(date, 'yyyy-MM') = FORMAT(MonthDate, 'yyyy-MM')), 0) AS totalDelivery
				FROM (
					SELECT 
						DATEFROMPARTS(YEAR(Date), MONTH(Date), 1) AS MonthDate,
						MixedPetQty,
						NonPetQty,
						AmberQty
					FROM ReceiveQuantity
					WHERE Date BETWEEN @startDate AND @endDate
				) AS MonthlyData
				GROUP BY MonthDate
				ORDER BY MonthDate;
			
        `

        // Await the pool connection
        const pool = await poolPromise;

        // Execute the received query
        let receivedResult;
        try {
            receivedResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(receivedQuery);
            console.log("Received Query Result:", receivedResult.recordset);
        } catch (err) {
            console.error("Error in received query:", err);
            return res.status(500).json({ error: "Failed to fetch received data", details: err.message });
        }

        // Execute the delivery query
        let deliveryResult;
        try {
            deliveryResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(deliveryQuery);
            console.log("Delivery Query Result:", deliveryResult.recordset);
        } catch (err) {
            console.error("Error in delivery query:", err);
            return res.status(500).json({ error: "Failed to fetch delivery data", details: err.message });
        }

        // Execute the supplier query
        let supplierResult;
        try {
            supplierResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(supplierQuery);
            console.log("Supplier Query Result:", supplierResult.recordset);
        } catch (err) {
            console.error("Error in supplier query:", err);
            return res.status(500).json({ error: "Failed to fetch supplier data", details: err.message });
        }
		
		 // Execute the Bhangari query
        let bhangariResult;
        try {
            bhangariResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(bhangariQuery);
            console.log("Bhangari Query Result:", bhangariResult.recordset);
        } catch (err) {
            console.error("Error in supplier query:", err);
            return res.status(500).json({ error: "Failed to fetch supplier data", details: err.message });
        }
		// Execute the Waste Picker query
        let pickerResult;
        try {
            pickerResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(pickerQuery);
            console.log("Picker Query Result:", pickerResult.recordset);
        } catch (err) {
            console.error("Error in picker query:", err);
            return res.status(500).json({ error: "Failed to fetch supplier data", details: err.message });
        }
		// Execute the Others query
        let othersResult;
        try {
            othersResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(othersQuery);
            console.log("Others Query Result:", othersResult.recordset);
        } catch (err) {
            console.error("Error in Others query:", err);
            return res.status(500).json({ error: "Failed to fetch supplier data", details: err.message });
        }
		// Execute the IWP query
        let iwpResult;
        try {
            iwpResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(iwpQuery);
            console.log("IWP Query Result:", iwpResult.recordset);
        } catch (err) {
            console.error("Error in iwp query:", err);
            return res.status(500).json({ error: "Failed to fetch supplier data", details: err.message });
        }
		
		 // Execute the Collection query
        let marineResult;
        try {
            marineResult = await pool.request()
                .input('startDate', sql.Date, formattedStartDate)
                .input('endDate', sql.Date, formattedEndDate)
                .query(marineQuery);
            console.log("marine Query Result:", marineResult.recordset);
        } catch (err) {
            console.error("Error in marine query:", err);
            return res.status(500).json({ error: "Failed to fetch marine data", details: err.message });
        }

				   // Execute the monthly data query
			let monthlyDataResult;
			try {
				monthlyDataResult = await pool.request()
					.input('startDate', sql.Date, formattedStartDate)
					.input('endDate', sql.Date, formattedEndDate)
					.query(monthlyDataQuery);
				console.log("Monthly Data Query Result:", monthlyDataResult.recordset);
			} catch (err) {
				console.error("Error in monthly data query:", err);
				return res.status(500).json({ error: "Failed to fetch monthly data", details: err.message });
			}

			// Extract month-wise data
			const months = monthlyDataResult.recordset.map(row => row.month);
			const monthlyReceived = monthlyDataResult.recordset.map(row => row.totalReceived || 0);
			const monthlyDelivery = monthlyDataResult.recordset.map(row => row.totalDelivery || 0);

			console.log("Months:", months);
			console.log("Monthly Received:", monthlyReceived);
			console.log("Monthly Delivery:", monthlyDelivery);

        // Respond with the results
        res.json({
            totalReceived: receivedResult.recordset[0]?.totalReceived || 0,
            totalDelivery: deliveryResult.recordset[0]?.totalDelivery || 0,
            totalSuppliers: supplierResult.recordset[0]?.totalSuppliers || 0,
			totalBhangari: bhangariResult.recordset[0]?.bhangariOwnerCount || 0,
			totalPicker: pickerResult.recordset[0]?.wastepickerCount || 0,
			totalOthers: othersResult.recordset[0]?.othersCount || 0,
			totalIwp: iwpResult.recordset[0]?.iwpCount || 0,
			marineUsage: marineResult.recordset[0]?.total_qty || 0,
            months, // Add month-wise data to the response
            monthlyReceived,
            monthlyDelivery
        });
    } catch (err) {
        console.error("Error in API:", err);
        res.status(500).json({ error: "Internal Server Error", details: err.message });
    }
});



// TotalDelivery RBU Wise details



app.get("/getRBUWiseDeliveryDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format); // Add this log

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT fromRBU, date, productType, quantity
            FROM Delivery
            WHERE date BETWEEN ${startDate} AND ${endDate}
            ORDER BY fromRBU, date, productType;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            // Generate Excel file
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Delivery Details');

            // Add headers and rows
            worksheet.columns = [
                { header: 'Date', key: 'date', width: 15 },
                { header: 'RBU', key: 'fromRBU', width: 10 },
                { header: 'Product Type', key: 'productType', width: 15 },
                { header: 'Quantity', key: 'quantity', width: 15 }
            ];
            result.recordset.forEach(row => {
                worksheet.addRow({
                    date: row.date,
                    fromRBU: row.fromRBU,
                    productType: row.productType,
                    quantity: row.quantity
                });
            });

            // Set response headers for Excel download
            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=delivery_details.xlsx'
            );

            // Write Excel file to response
            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            // Generate CSV file
            const csvWriter = createCsvWriter({
                path: 'delivery_details.csv',
                header: [
                    { id: 'date', title: 'Date' },
                    { id: 'fromRBU', title: 'RBU' },
                    { id: 'productType', title: 'Product Type' },
                    { id: 'quantity', title: 'Quantity' }
                ]
            });

            // Write CSV file to response
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=delivery_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('delivery_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                // Delete the temporary CSV file after download
                fs.unlinkSync('delivery_details.csv');
            });
        } else {
            // Return JSON response by default
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching RBU-wise delivery:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



// Total Factory receive RBU Wise details
app.get("/getRBUWiseReceiveDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format); // Add this log

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT fromRBU, ReceiveDate, productType, quantity
            FROM Receive
            WHERE ReceiveDate BETWEEN ${startDate} AND ${endDate}
            ORDER BY fromRBU, ReceiveDate, productType;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            // Generate Excel file
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Factory Receive Details');

            // Add headers and rows
            worksheet.columns = [
                { header: 'Date', key: 'ReceiveDate', width: 15 },
                { header: 'RBU', key: 'fromRBU', width: 10 },
                { header: 'Product Type', key: 'productType', width: 15 },
                { header: 'Quantity', key: 'quantity', width: 15 }
            ];
            result.recordset.forEach(row => {
                worksheet.addRow({
                    ReceiveDate: row.ReceiveDate,
                    fromRBU: row.fromRBU,
                    productType: row.productType,
                    quantity: row.quantity
                });
            });

            // Set response headers for Excel download
            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=factory_receive_details.xlsx'
            );

            // Write Excel file to response
            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            // Generate CSV file
            const csvWriter = createCsvWriter({
                path: 'Factory_receive_details.csv',
                header: [
                    { id: 'ReceiveDate', title: 'Date' },
                    { id: 'fromRBU', title: 'RBU' },
                    { id: 'productType', title: 'Product Type' },
                    { id: 'quantity', title: 'Quantity' }
                ]
            });

            // Write CSV file to response
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=factory_receive_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('factory_receive_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                // Delete the temporary CSV file after download
                fs.unlinkSync('factory_receive_details.csv');
            });
        } else {
            // Return JSON response by default
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching RBU-wise receive details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


app.get("/getRBUWiseReceiveHubDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format);

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT Date, RBU, MixedPetQty, NonPetQty, AmberQty, SUM(MixedPetQty + NonPetQty + AmberQty) AS total_qty
            FROM ReceiveQuantity
            WHERE Date BETWEEN ${startDate} AND ${endDate}
            GROUP BY RBU, Date, MixedPetQty, NonPetQty, AmberQty;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            // Generate Excel file
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Hub Receive Details');

            // Add headers and rows
            worksheet.columns = [
                { header: 'Date', key: 'Date', width: 15 },
                { header: 'RBU', key: 'RBU', width: 10 },
                { header: 'Mixed Pet Qty', key: 'MixedPetQty', width: 15 },
                { header: 'Non Pet Qty', key: 'NonPetQty', width: 15 },
                { header: 'Amber Qty', key: 'AmberQty', width: 15 },
                { header: 'Total Qty', key: 'total_qty', width: 15 }
            ];
            result.recordset.forEach(row => {
                worksheet.addRow({
                    Date: row.Date,
                    RBU: row.RBU,
                    MixedPetQty: row.MixedPetQty,
                    NonPetQty: row.NonPetQty,
                    AmberQty: row.AmberQty,
                    total_qty: row.total_qty
                });
            });

            // Set response headers for Excel download
            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=hub_receive_details.xlsx'
            );

            // Write Excel file to response
            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            // Generate CSV file
            const csvWriter = createCsvWriter({
                path: 'hub_receive_details.csv',
                header: [
                    { id: 'Date', title: 'Date' },
                    { id: 'RBU', title: 'RBU' },
                    { id: 'MixedPetQty', title: 'Mixed Pet Qty' },
                    { id: 'NonPetQty', title: 'Non Pet Qty' },
                    { id: 'AmberQty', title: 'Amber Qty' },
                    { id: 'total_qty', title: 'Total Qty' }
                ]
            });

            // Write CSV file to response
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=hub_receive_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('hub_receive_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                // Delete the temporary CSV file after download
                fs.unlinkSync('hub_receive_details.csv');
            });
        } else {
            // Return JSON response by default
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching RBU-wise hub receive details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



app.get("/getAllSupplierDetails", async (req, res) => {
    const { format, rbu } = req.query; // Add rbu as a query parameter

    try {
        let query = `
            SELECT SupplierId, Rbu, Date, Name, Address, Phone, Male, Female, Others, Category
            FROM Suppliers
        `;

        // Add RBU filter if provided
        if (rbu) {
            query += ` WHERE Rbu = @rbu`;
        }

        query += ` ORDER BY SupplierId ASC, Date DESC;`; // Sort by SupplierId first, then by Date

        // Create a request object
        const request = new sql.Request();
        if (rbu) {
            request.input('rbu', sql.NVarChar, rbu); // Add RBU as a parameter
        }

        const result = await request.query(query);

        // Replace null or undefined numeric fields with 0, and non-numeric fields with empty strings
        const processedData = result.recordset.map(row => ({
            SupplierId: row.SupplierId || "",
            Rbu: row.Rbu || "",
            Date: row.Date || "",
            Name: row.Name || "",
            Address: row.Address || "",
            Phone: row.Phone || "",
            Male: row.Male !== null && row.Male !== undefined ? row.Male : 0,
            Female: row.Female !== null && row.Female !== undefined ? row.Female : 0,
            Others: row.Others !== null && row.Others !== undefined ? row.Others : 0,
            Category: row.Category || ""
        }));

        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Supplier Details');

            worksheet.columns = [
                { header: 'Supplier ID', key: 'SupplierId', width: 15 },
                { header: 'RBU', key: 'Rbu', width: 10 },
                { header: 'Date', key: 'Date', width: 15 },
                { header: 'Name', key: 'Name', width: 20 },
                { header: 'Address', key: 'Address', width: 30 },
                { header: 'Phone', key: 'Phone', width: 15 },
                { header: 'Male', key: 'Male', width: 10 },
                { header: 'Female', key: 'Female', width: 10 },
                { header: 'Others', key: 'Others', width: 10 },
                { header: 'Category', key: 'Category', width: 15 }
            ];

            processedData.forEach(row => {
                worksheet.addRow(row);
            });

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=supplier_details.xlsx');

            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            const csvWriter = createCsvWriter({
                path: 'supplier_details.csv',
                header: [
                    { id: 'SupplierId', title: 'Supplier ID' },
                    { id: 'Rbu', title: 'RBU' },
                    { id: 'Date', title: 'Date' },
                    { id: 'Name', title: 'Name' },
                    { id: 'Address', title: 'Address' },
                    { id: 'Phone', title: 'Phone' },
                    { id: 'Male', title: 'Male' },
                    { id: 'Female', title: 'Female' },
                    { id: 'Others', title: 'Others' },
                    { id: 'Category', title: 'Category' }
                ]
            });

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=supplier_details.csv');

            await csvWriter.writeRecords(processedData);
            res.download('supplier_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                fs.unlinkSync('supplier_details.csv');
            });
        } else {
            res.json({ data: processedData });
        }
    } catch (err) {
        console.error("Error fetching supplier details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});

app.get("/getBhangariDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format);

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT 
                SelectedDate as Date,
                RBU,
                DataCollectorName,
                DataCollectorPhone,
                Location,
                GISLocation,
                BhangariName,
                Category,
                BhangariLocation,
                OwnerName,
                Gender,
                PhoneNumber,
                ContactAddress,
                MaleWorkers,
                FemaleWorkers,
                OthersWorkers,
                MaleIWPs,
                FemaleIWPs,
                OthersIWPs,
                PurchasePriceMixed,
                PurchasePricePET,
                OtherCosting,
                SellingPriceMixed,
                SellingPricePET,
                NetProfit,
                MonthlyPlasticPET,
                MonthlyPlasticHDPE,
                MonthlyPlasticLDPE,
                MonthlyPlasticOthers,
                OrgType,
                TradeLicence,
                TinNumber,
                BankAccount,
                NagadNumber,
                YearsInBusiness,
                FrequentCustomerName,
                CustomerDistance,
                PaymentSupplier,
                Transportation,
                PaymentCustomer,
                Remarks
            FROM BhangariData
            WHERE SelectedDate BETWEEN ${startDate} AND ${endDate}
            ORDER BY SelectedDate, RBU;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Bhangari Details');

            worksheet.columns = [
                { header: 'Date', key: 'Date', width: 20 },
                { header: 'RBU', key: 'RBU', width: 10 },
                { header: 'Data Collector Name', key: 'DataCollectorName', width: 20 },
                { header: 'Data Collector Phone', key: 'DataCollectorPhone', width: 20 },
                { header: 'Location', key: 'Location', width: 20 },
                { header: 'GIS Location', key: 'GISLocation', width: 20 },
                { header: 'Bhangari Name', key: 'BhangariName', width: 20 },
                { header: 'Category', key: 'Category', width: 15 },
                { header: 'Bhangari Location', key: 'BhangariLocation', width: 20 },
                { header: 'Owner Name', key: 'OwnerName', width: 20 },
                { header: 'Gender', key: 'Gender', width: 10 },
                { header: 'Phone Number', key: 'PhoneNumber', width: 15 },
                { header: 'Contact Address', key: 'ContactAddress', width: 25 },
                { header: 'Male Workers', key: 'MaleWorkers', width: 15 },
                { header: 'Female Workers', key: 'FemaleWorkers', width: 15 },
                { header: 'Other Workers', key: 'OthersWorkers', width: 15 },
                { header: 'Male IWPs', key: 'MaleIWPs', width: 15 },
                { header: 'Female IWPs', key: 'FemaleIWPs', width: 15 },
                { header: 'Other IWPs', key: 'OthersIWPs', width: 15 },
                { header: 'Purchase Price (Mixed)', key: 'PurchasePriceMixed', width: 20 },
                { header: 'Purchase Price (PET)', key: 'PurchasePricePET', width: 20 },
                { header: 'Other Costing', key: 'OtherCosting', width: 15 },
                { header: 'Selling Price (Mixed)', key: 'SellingPriceMixed', width: 20 },
                { header: 'Selling Price (PET)', key: 'SellingPricePET', width: 20 },
                { header: 'Net Profit', key: 'NetProfit', width: 15 },
                { header: 'Monthly PET (kg)', key: 'MonthlyPlasticPET', width: 15 },
                { header: 'Monthly HDPE (kg)', key: 'MonthlyPlasticHDPE', width: 15 },
                { header: 'Monthly LDPE (kg)', key: 'MonthlyPlasticLDPE', width: 15 },
                { header: 'Monthly Others (kg)', key: 'MonthlyPlasticOthers', width: 15 },
                { header: 'Organization Type', key: 'OrgType', width: 20 },
                { header: 'Trade Licence', key: 'TradeLicence', width: 20 },
                { header: 'TIN Number', key: 'TinNumber', width: 20 },
                { header: 'Bank Account', key: 'BankAccount', width: 20 },
                { header: 'Nagad Number', key: 'NagadNumber', width: 20 },
                { header: 'Years in Business', key: 'YearsInBusiness', width: 20 },
                { header: 'Frequent Customer', key: 'FrequentCustomerName', width: 25 },
                { header: 'Customer Distance (km)', key: 'CustomerDistance', width: 25 },
                { header: 'Payment to Supplier', key: 'PaymentSupplier', width: 25 },
                { header: 'Transportation', key: 'Transportation', width: 20 },
                { header: 'Payment from Customer', key: 'PaymentCustomer', width: 25 },
                { header: 'Remarks', key: 'Remarks', width: 30 }
            ];

            result.recordset.forEach(row => {
                worksheet.addRow(row);
            });

            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=bhangari_details.xlsx'
            );

            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            const csvWriter = createCsvWriter({
                path: 'bhangari_details.csv',
                header: [
                    { id: 'Date', title: 'Date' },
                    { id: 'RBU', title: 'RBU' },
                    { id: 'DataCollectorName', title: 'Data Collector Name' },
                    { id: 'DataCollectorPhone', title: 'Data Collector Phone' },
                    { id: 'Location', title: 'Location' },
                    { id: 'GISLocation', title: 'GIS Location' },
                    { id: 'BhangariName', title: 'Bhangari Name' },
                    { id: 'Category', title: 'Category' },
                    { id: 'BhangariLocation', title: 'Bhangari Location' },
                    { id: 'OwnerName', title: 'Owner Name' },
                    { id: 'Gender', title: 'Gender' },
                    { id: 'PhoneNumber', title: 'Phone Number' },
                    { id: 'ContactAddress', title: 'Contact Address' },
                    { id: 'MaleWorkers', title: 'Male Workers' },
                    { id: 'FemaleWorkers', title: 'Female Workers' },
                    { id: 'OthersWorkers', title: 'Other Workers' },
                    { id: 'MaleIWPs', title: 'Male IWPs' },
                    { id: 'FemaleIWPs', title: 'Female IWPs' },
                    { id: 'OthersIWPs', title: 'Other IWPs' },
                    { id: 'PurchasePriceMixed', title: 'Purchase Price (Mixed)' },
                    { id: 'PurchasePricePET', title: 'Purchase Price (PET)' },
                    { id: 'OtherCosting', title: 'Other Costing' },
                    { id: 'SellingPriceMixed', title: 'Selling Price (Mixed)' },
                    { id: 'SellingPricePET', title: 'Selling Price (PET)' },
                    { id: 'NetProfit', title: 'Net Profit' },
                    { id: 'MonthlyPlasticPET', title: 'Monthly PET (kg)' },
                    { id: 'MonthlyPlasticHDPE', title: 'Monthly HDPE (kg)' },
                    { id: 'MonthlyPlasticLDPE', title: 'Monthly LDPE (kg)' },
                    { id: 'MonthlyPlasticOthers', title: 'Monthly Others (kg)' },
                    { id: 'OrgType', title: 'Organization Type' },
                    { id: 'TradeLicence', title: 'Trade Licence' },
                    { id: 'TinNumber', title: 'TIN Number' },
                    { id: 'BankAccount', title: 'Bank Account' },
                    { id: 'NagadNumber', title: 'Nagad Number' },
                    { id: 'YearsInBusiness', title: 'Years in Business' },
                    { id: 'FrequentCustomerName', title: 'Frequent Customer' },
                    { id: 'CustomerDistance', title: 'Customer Distance (km)' },
                    { id: 'PaymentSupplier', title: 'Payment to Supplier' },
                    { id: 'Transportation', title: 'Transportation' },
                    { id: 'PaymentCustomer', title: 'Payment from Customer' },
                    { id: 'Remarks', title: 'Remarks' }
                ]
            });

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=bhangari_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('bhangari_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                fs.unlinkSync('bhangari_details.csv');
            });
        } else {
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching Bhangari details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



app.get("/getWorkerDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format);

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT 
                selectedDate as Date,
                rbu as RBU,
                collectorName as CollectorName,
                collectorPhone as CollectorPhone,
                location as Location,
                gender as Gender,
                disability as Disability,
                training as Training,
                employmentStatus as EmploymentStatus,
                workerName as WorkerName,
                workerPhone as WorkerPhone,
                workerAddress as WorkerAddress,
                workerAge as WorkerAge,
                plasticQuantity as PlasticQuantity,
                totalPayment as TotalPayment,
                remarks as Remarks
            FROM WorkerData
            WHERE selectedDate BETWEEN ${startDate} AND ${endDate}
            ORDER BY selectedDate, rbu;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Worker Details');

            worksheet.columns = [
                { header: 'Date', key: 'Date', width: 20 },
                { header: 'RBU', key: 'RBU', width: 10 },
                { header: 'Collector Name', key: 'CollectorName', width: 20 },
                { header: 'Collector Phone', key: 'CollectorPhone', width: 15 },
                { header: 'Location', key: 'Location', width: 20 },
                { header: 'Gender', key: 'Gender', width: 10 },
                { header: 'Disability', key: 'Disability', width: 10 },
                { header: 'Training', key: 'Training', width: 10 },
                { header: 'Employment Status', key: 'EmploymentStatus', width: 15 },
                { header: 'Worker Name', key: 'WorkerName', width: 20 },
                { header: 'Worker Phone', key: 'WorkerPhone', width: 15 },
                { header: 'Worker Address', key: 'WorkerAddress', width: 25 },
                { header: 'Worker Age', key: 'WorkerAge', width: 10 },
                { header: 'Plastic Quantity (kg)', key: 'PlasticQuantity', width: 20 },
                { header: 'Total Payment', key: 'TotalPayment', width: 15 },
                { header: 'Remarks', key: 'Remarks', width: 30 }
            ];

            result.recordset.forEach(row => {
                worksheet.addRow(row);
            });

            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=worker_details.xlsx'
            );

            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            const csvWriter = createCsvWriter({
                path: 'worker_details.csv',
                header: [
                    { id: 'Date', title: 'Date' },
                    { id: 'RBU', title: 'RBU' },
                    { id: 'CollectorName', title: 'Collector Name' },
                    { id: 'CollectorPhone', title: 'Collector Phone' },
                    { id: 'Location', title: 'Location' },
                    { id: 'Gender', title: 'Gender' },
                    { id: 'Disability', title: 'Disability' },
                    { id: 'Training', title: 'Training' },
                    { id: 'EmploymentStatus', title: 'Employment Status' },
                    { id: 'WorkerName', title: 'Worker Name' },
                    { id: 'WorkerPhone', title: 'Worker Phone' },
                    { id: 'WorkerAddress', title: 'Worker Address' },
                    { id: 'WorkerAge', title: 'Worker Age' },
                    { id: 'PlasticQuantity', title: 'Plastic Quantity (kg)' },
                    { id: 'TotalPayment', title: 'Total Payment' },
                    { id: 'Remarks', title: 'Remarks' }
                ]
            });

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=worker_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('worker_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                fs.unlinkSync('worker_details.csv');
            });
        } else {
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching Worker details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


app.get("/getPickerDetails", async (req, res) => {
    const { startDate, endDate, format } = req.query;
    console.log("Received startDate:", startDate);
    console.log("Received endDate:", endDate);
    console.log("Received format:", format);

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const result = await sql.query`
            SELECT 
                SelectedDate as Date,
                RBU,
                DataCollectorName,
                DataCollectorPhone,
                Location,
                Gender,
                PickerName,
                PickerPhone,
                PickerAddress,
                PickerAge,
                DailyCollection,
                Experience,
                MaterialType,
                WorkingHours,
                DailyIncome,
                ProtectiveGearDetails,
                HealthIssues,
                HealthProblems,
                Challenges,
                Training,
                TrainingDetails,
                Remarks
            FROM PickerData
            WHERE SelectedDate BETWEEN ${startDate} AND ${endDate}
            ORDER BY SelectedDate, RBU;
        `;

        console.log("Query Result:", result.recordset);

        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Picker Details');

            worksheet.columns = [
                { header: 'Date', key: 'Date', width: 20 },
                { header: 'RBU', key: 'RBU', width: 10 },
                { header: 'Data Collector Name', key: 'DataCollectorName', width: 20 },
                { header: 'Data Collector Phone', key: 'DataCollectorPhone', width: 15 },
                { header: 'Location', key: 'Location', width: 20 },
                { header: 'Gender', key: 'Gender', width: 10 },
                { header: 'Picker Name', key: 'PickerName', width: 20 },
                { header: 'Picker Phone', key: 'PickerPhone', width: 15 },
                { header: 'Picker Address', key: 'PickerAddress', width: 25 },
                { header: 'Picker Age', key: 'PickerAge', width: 10 },
                { header: 'Daily Collection (kg)', key: 'DailyCollection', width: 20 },
                { header: 'Experience (years)', key: 'Experience', width: 20 },
                { header: 'Material Type', key: 'MaterialType', width: 15 },
                { header: 'Working Hours', key: 'WorkingHours', width: 15 },
                { header: 'Daily Income', key: 'DailyIncome', width: 15 },
                { header: 'Protective Gear', key: 'ProtectiveGearDetails', width: 20 },
                { header: 'Health Issues', key: 'HealthIssues', width: 20 },
                { header: 'Health Problems', key: 'HealthProblems', width: 20 },
                { header: 'Challenges', key: 'Challenges', width: 20 },
                { header: 'Training', key: 'Training', width: 15 },
                { header: 'Training Details', key: 'TrainingDetails', width: 25 },
                { header: 'Remarks', key: 'Remarks', width: 30 }
            ];

            result.recordset.forEach(row => {
                worksheet.addRow(row);
            });

            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                'attachment; filename=picker_details.xlsx'
            );

            await workbook.xlsx.write(res);
            res.end();
        } else if (format === 'csv') {
            const csvWriter = createCsvWriter({
                path: 'picker_details.csv',
                header: [
                    { id: 'Date', title: 'Date' },
                    { id: 'RBU', title: 'RBU' },
                    { id: 'DataCollectorName', title: 'Data Collector Name' },
                    { id: 'DataCollectorPhone', title: 'Data Collector Phone' },
                    { id: 'Location', title: 'Location' },
                    { id: 'Gender', title: 'Gender' },
                    { id: 'PickerName', title: 'Picker Name' },
                    { id: 'PickerPhone', title: 'Picker Phone' },
                    { id: 'PickerAddress', title: 'Picker Address' },
                    { id: 'PickerAge', title: 'Picker Age' },
                    { id: 'DailyCollection', title: 'Daily Collection (kg)' },
                    { id: 'Experience', title: 'Experience (years)' },
                    { id: 'MaterialType', title: 'Material Type' },
                    { id: 'WorkingHours', title: 'Working Hours' },
                    { id: 'DailyIncome', title: 'Daily Income' },
                    { id: 'ProtectiveGearDetails', title: 'Protective Gear' },
                    { id: 'HealthIssues', title: 'Health Issues' },
                    { id: 'HealthProblems', title: 'Health Problems' },
                    { id: 'Challenges', title: 'Challenges' },
                    { id: 'Training', title: 'Training' },
                    { id: 'TrainingDetails', title: 'Training Details' },
                    { id: 'Remarks', title: 'Remarks' }
                ]
            });

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=picker_details.csv');

            await csvWriter.writeRecords(result.recordset);
            res.download('picker_details.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    res.status(500).json({ error: "Failed to download CSV file" });
                }
                fs.unlinkSync('picker_details.csv');
            });
        } else {
            res.json({ data: result.recordset });
        }
    } catch (err) {
        console.error("Error fetching Picker details:", err);
        res.status(500).json({ error: "Database query error" });
    }
});



app.get('/workerPaymentReport', async (req, res) => {
    const { startDate, endDate, format } = req.query; // Fixed format issue

    if (!startDate || !endDate) {
        return res.status(400).json({ status: 'error', message: 'Start date and end date are required.' });
    }

    try {
        const pool = await poolPromise;

        const rateResult = await pool.request().query(`
            SELECT TOP 1 RatePerKg FROM RateConfig ORDER BY EffectiveDate DESC
        `);
        const ratePerKg = rateResult.recordset.length > 0 ? rateResult.recordset[0].RatePerKg : 50; 

        const result = await pool.request()
            .input('startDate', sql.Date, startDate)
            .input('endDate', sql.Date, endDate)
            .input('ratePerKg', sql.Decimal(10, 2), ratePerKg)
            .query(`
                WITH CollectedData AS (
                    SELECT 
                        pickerPhone, 
                        MIN(pickerName) AS pickerName, 
                        SUM(COALESCE(dailyCollection, 0)) AS totalCollected
                    FROM PickerData
                    WHERE SelectedDate BETWEEN @startDate AND @endDate
                    GROUP BY pickerPhone
                ), 
                PaidData AS (
                    SELECT 
                        pickerPhone, 
                        COALESCE(SUM(amountPaid), 0) AS totalPaid
                    FROM PaymentRecords
                    GROUP BY pickerPhone
                )
                SELECT 
                    c.pickerPhone,
                    c.pickerName,
                    c.totalCollected,
                    COALESCE(p.totalPaid, 0) AS totalPaid,
                    c.totalCollected * 49 AS totalAmount,
                    (c.totalCollected * 49 - COALESCE(p.totalPaid, 0)) AS remainingAmount
                FROM CollectedData c
                LEFT JOIN PaidData p ON c.pickerPhone = p.pickerPhone
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ status: 'error', message: 'No Pickerr data found for the selected date range.' });
        }

        // Handle download requests
        if (format === 'excel') {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Picker Payment Report');

            worksheet.columns = [
                { header: 'Picker Phone', key: 'pickerPhone', width: 15 },
                { header: 'Picker Name', key: 'pickerName', width: 20 },
                { header: 'Total Collected (kg)', key: 'totalCollected', width: 20 },
                { header: 'Total Amount', key: 'totalAmount', width: 15 },
                { header: 'Total Paid', key: 'totalPaid', width: 15 },
                { header: 'Remaining Amount', key: 'remainingAmount', width: 20 }
            ];

            result.recordset.forEach(row => worksheet.addRow(row));

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=picker_payment_report.xlsx');

            await workbook.xlsx.write(res);
            return res.end();
        } else if (format === 'csv') {
            const csvWriter = createCsvWriter({
                path: 'picker_payment_report.csv',
                header: [
                    { id: 'pickerPhone', title: 'Picker Phone' },
                    { id: 'pickerName', title: 'Picker Name' },
                    { id: 'totalCollected', title: 'Total Collected (kg)' },
                    { id: 'totalAmount', title: 'Total Amount' },
                    { id: 'totalPaid', title: 'Total Paid' },
                    { id: 'remainingAmount', title: 'Remaining Amount' }
                ]
            });

            await csvWriter.writeRecords(result.recordset);

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=picker_payment_report.csv');

            return res.download('picker_payment_report.csv', (err) => {
                if (err) {
                    console.error("Error downloading CSV file:", err);
                    return res.status(500).json({ error: "Failed to download CSV file" });
                }
                fs.unlinkSync('picker_payment_report.csv');
            });
        } else {
            res.json({ status: 'success', data: result.recordset });
        }
    } catch (err) {
        console.error('Error fetching worker report:', err);
        res.status(500).json({ status: 'error', message: 'Failed to fetch worker report.' });
    }
});

app.post('/addVolunteer', async (req, res) => {
    const { volunteerName, volunteerPhone } = req.body;

    // Validate input
    if (!volunteerName || !volunteerPhone) {
        return res.status(400).json({ status: 'error', message: 'All fields are required.' });
    }

    try {
        const pool = await poolPromise;
        await pool.request()
            .input('volunteerName', sql.NVarChar, volunteerName)
            .input('volunteerPhone', sql.NVarChar, volunteerPhone)
            .query(`
                INSERT INTO Volunteers (volunteer_name, volunteer_phone) 
                VALUES (@volunteerName, @volunteerPhone)`);

        res.status(200).json({ status: 'success', message: 'Volunteer added successfully.' });
    } catch (err) {
        console.error('Error adding volunteer:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to add volunteer.' });
    }
});


app.get('/getVolunteers', async (req, res) => {
  try {
    // Using poolPromise for the database connection
    const pool = await poolPromise;

    // Querying the Volunteers table
    const result = await pool.request().query('SELECT volunteer_name, volunteer_phone FROM Volunteers');

    // Prepare the volunteers to send as JSON response
    const volunteers = result.recordset.map(volunteer => ({
      volunteer_name: volunteer.volunteer_name,
      volunteer_phone: volunteer.volunteer_phone
    }));

    // Check if there are any volunteers and respond accordingly
    if (volunteers.length > 0) {
      console.log('Sending JSON response...');
      res.status(200).json(volunteers);
    } else {
      console.log('No volunteers found.');
      res.status(404).json({ message: 'No volunteers found' });
    }

  } catch (error) {
    console.error('Error fetching volunteers:', error.message);
    res.status(500).json({ message: 'Error fetching volunteers', error: error.message });
  }
});

//Fifo for rbu delivery

app.get('/getCombinedData', async (req, res) => {
    const { startDate, endDate } = req.query;

    // Validate Dates
    if (!startDate || !endDate) {
        return res.status(400).json({ status: 'error', message: 'Missing startDate or endDate' });
    }

    try {
        // Using poolPromise for the database connection
        const pool = await poolPromise;

        // Fetch Receipt Data with Supplier Name
        const receiptQuery = `
            SELECT 
					rq.RBU,
					rq.SupplierId,
					s.Name AS SupplierName,
					rq.Date AS ReceiptDate,
					(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) AS total_qty
				FROM 
					ReceiveQuantity rq
				INNER JOIN 
					suppliers s ON rq.SupplierId = s.SupplierId
				WHERE 
					rq.Date <= @endDate
				ORDER BY 
					rq.Date ASC
        `;
        const receiptResult = await pool.request()
            .input('startDate', sql.DateTime, new Date(startDate)) // Use DateTime for proper date comparison
            .input('endDate', sql.DateTime, new Date(endDate)) // Use DateTime for proper date comparison
            .query(receiptQuery);

        // Fetch Delivery Data
        const deliveryQuery = `
            SELECT 
                fromRBU, 
                SUM(quantity) AS total_delivery, 
                date AS DeliveryDate -- Include the delivery date
            FROM 
                delivery
            WHERE 
                date BETWEEN @startDate AND @endDate
            GROUP BY 
                fromRBU, date
        `;
        const deliveryResult = await pool.request()
            .input('startDate', sql.DateTime, new Date(startDate)) // Use DateTime for proper date comparison
            .input('endDate', sql.DateTime, new Date(endDate)) // Use DateTime for proper date comparison
            .query(deliveryQuery);

        // Fetch Supplier Data (if still needed)
        const supplierQuery = `
            SELECT 
                SupplierId, 
                Name
            FROM 
                suppliers
            WHERE 
                Date BETWEEN @startDate AND @endDate
        `;
        const supplierResult = await pool.request()
            .input('startDate', sql.DateTime, new Date(startDate)) // Use DateTime for proper date comparison
            .input('endDate', sql.DateTime, new Date(endDate)) // Use DateTime for proper date comparison
            .query(supplierQuery);

        // Combine Data into a Single Response
        const combinedData = {
            receiptData: receiptResult.recordset,
            deliveryData: deliveryResult.recordset,
            supplierData: supplierResult.recordset
        };

        console.log('Combined Data:', combinedData); // Debugging: Log the combined data

        // Send Response
        res.status(200).json(combinedData);
    } catch (err) {
        console.error('Error fetching combined data:', err.message);
        res.status(500).json({ status: 'error', message: 'Failed to fetch combined data' });
    }
});

// fifo for Production

app.get('/getProductionBreakdown', async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ status: 'error', message: 'Missing startDate or endDate' });
    }

    try {
        const pool = await poolPromise;

        // Query 1: Production
        const productionRequest = pool.request();
        productionRequest.input('startDate', sql.Date, startDate);
        productionRequest.input('endDate', sql.Date, endDate);

        const productionQuery = `
            SELECT 
                id, 
                CONVERT(varchar, Date, 23) AS productionDate,
                ProductType, 
                Quantity 
            FROM Production
            WHERE Date BETWEEN @startDate AND @endDate
            ORDER BY Date ASC
        `;

        const productionResult = await productionRequest.query(productionQuery);

        // Query 2: Receipts from both FactorySuppliers and ReceiveQuantity
        const receiptRequest = pool.request();
        receiptRequest.input('startDate', sql.Date, startDate);
        receiptRequest.input('endDate', sql.Date, endDate);

        const receiptQuery = `
			 SELECT 
			'ISSUE' AS sourceType,
			CONVERT(varchar, fi.Date, 23) AS receiveDate,
			fi.supplierId AS SupplierID,
			s.Name AS SupplierName,
			s.Rbu AS RBU,
			fi.Quantity,
			1 AS priority
		FROM FactoryIssue fi
		JOIN Suppliers s ON fi.supplierId = s.SupplierId
		WHERE fi.Date BETWEEN @startDate AND @endDate
		ORDER BY receiveDate ASC;



        `;

        const receiptResult = await receiptRequest.query(receiptQuery);

        const productionRecords = productionResult.recordset;
        const allReceipts = receiptResult.recordset;

        const productionBreakdown = [];
        const availableReceipts = [...allReceipts];

        productionRecords.forEach(production => {
            const breakdown = {
                productionDate: production.productionDate,
                productType: production.ProductType,
                totalQuantity: production.Quantity,
                suppliers: [],
                remainingQty: production.Quantity
            };

            for (let i = 0; i < availableReceipts.length && breakdown.remainingQty > 0; i++) {
                const receipt = availableReceipts[i];

                if (receipt.receiveDate > production.productionDate) continue;

                if (receipt.Quantity > 0) {
                    const allocateQty = Math.min(receipt.Quantity, breakdown.remainingQty);

                    let supplier = breakdown.suppliers.find(s => s.supplierId === receipt.SupplierID);
                    if (!supplier) {
                      supplier = {
							supplierId: receipt.SupplierID,
							supplierName: receipt.SupplierName,
							rbu: receipt.RBU,
							allocatedQuantity: 0
						};

                        breakdown.suppliers.push(supplier);
                    }

                    supplier.allocatedQuantity += allocateQty;
                    receipt.Quantity -= allocateQty;
                    breakdown.remainingQty -= allocateQty;
                }
            }

            productionBreakdown.push(breakdown);
        });

        res.status(200).json({
            status: 'success',
            data: productionBreakdown.map(prod => ({
                productionDate: prod.productionDate,
                productType: prod.productType,
                totalQuantity: prod.totalQuantity,
                suppliers: prod.suppliers
            }))
        });

    } catch (err) {
        console.error('Error in getProductionBreakdown:', err);
        res.status(500).json({ status: 'error', message: 'Failed to generate production breakdown' });
    }
});

app.post('/createBatch', async (req, res) => {
    const { batchId, productionDate, productType, totalQuantity, suppliers } = req.body;

    if (!batchId || !productionDate || !productType || isNaN(totalQuantity) || !Array.isArray(suppliers)) {
        return res.status(400).json({ 
            status: 'error',
            error: 'Missing required fields'
        });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);
    
    try {
        await transaction.begin();

        // Check if BatchID already exists
        const existingBatchResult = await new sql.Request(transaction)
            .input('BatchID', sql.NVarChar(50), batchId)
            .query('SELECT COUNT(*) as count FROM Batches WHERE BatchID = @BatchID');

        if (existingBatchResult.recordset[0].count > 0) {
            throw new Error('Batch with this ID already exists');
        }

        // 1. Insert batch
        await new sql.Request(transaction)
            .input('BatchID', sql.NVarChar(50), batchId)
            .input('ProductionDate', sql.Date, productionDate)
            .input('ProductType', sql.NVarChar(255), productType)
            .input('TotalQuantity', sql.Float, totalQuantity)
            .query(`
                INSERT INTO Batches (BatchID, ProductionDate, ProductType, TotalQuantity)
                VALUES (@BatchID, @ProductionDate, @ProductType, @TotalQuantity)
            `);

        // 2. Insert suppliers
       for (const supplier of suppliers) {
    const { supplierId, supplierName, allocatedQuantity } = supplier;

    // Fetch RBU from Suppliers table using supplierId
    const rbuResult = await new sql.Request(transaction)
        .input('SupplierID', sql.NVarChar(50), supplierId)
        .query(`SELECT Rbu FROM Suppliers WHERE SupplierId = @SupplierID`);

    const rbu = rbuResult.recordset.length > 0 ? rbuResult.recordset[0].Rbu : null;

    if (!rbu) {
        throw new Error(`RBU not found for supplier ${supplierId}`);
    }

    await new sql.Request(transaction)
        .input('BatchID', sql.NVarChar(50), batchId)
        .input('SupplierID', sql.NVarChar(50), supplierId)
        .input('SupplierName', sql.NVarChar(255), supplierName)
        .input('RBU', sql.NVarChar(100), rbu)
        .input('AllocatedQuantity', sql.Float, allocatedQuantity)
        .query(`
           INSERT INTO BatchSuppliers (BatchID, SupplierID, SupplierName, RBU, AllocatedQuantity)
           VALUES (@BatchID, @SupplierID, @SupplierName, @RBU, @AllocatedQuantity)
        `);
}


        await transaction.commit();
        res.json({ status: 'success', batchId });

    } catch (error) {
        await transaction.rollback();
        console.error('Batch creation failed:', error.message);
        res.status(500).json({
            status: 'error',
            error: error.message || 'Failed to create batch'
        });
    }
});




// Get batches API
app.get('/getBatches', async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .query('SELECT * FROM dbo.Batches ORDER BY ProductionDate DESC');

        const batches = result.recordset;

        // Get suppliers for each batch
        for (const batch of batches) {
            const suppliersResult = await pool.request()
                .input('BatchID', sql.NVarChar(50), batch.BatchID)
                .query(`
                    SELECT SupplierID, SupplierName, RBU, AllocatedQuantity 
					FROM dbo.BatchSuppliers 
					WHERE BatchID = @BatchID

                `);
            batch.suppliers = suppliersResult.recordset;
        }

        res.json({ status: 'success', data: batches });
    } catch (err) {
        console.error('Error in /getBatches:', err.message, err.stack);
        res.status(500).json({ 
            status: 'error', 
            message: 'Failed to fetch batches',
            details: err.message 
        });
    }
});



app.get('/getBatchSuppliers', async (req, res) => {
    try {
        const { batchId } = req.query;
        const pool = await poolPromise;
        
        const result = await pool.request()
            .input('BatchID', sql.NVarChar(50), batchId)
            .query(`
                SELECT SupplierName,RBU, AllocatedQuantity 
                FROM BatchSuppliers 
                WHERE BatchID = @BatchID
                ORDER BY AllocatedQuantity DESC
            `);
        
        res.json({
            status: 'success',
            suppliers: result.recordset
        });
        
    } catch (error) {
        console.error('Error fetching suppliers:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch supplier data'
        });
    }
});

app.get('/batchInfo/:batchId', async (req, res) => {
    try {
        const batchId = req.params.batchId;
        // Render a page showing all supplier information
        const pool = await poolPromise;
        
        const batchResult = await pool.request()
            .input('BatchID', sql.NVarChar(50), batchId)
            .query('SELECT * FROM Batches WHERE BatchID = @BatchID');
        
        const suppliersResult = await pool.request()
            .input('BatchID', sql.NVarChar(50), batchId)
            .query('SELECT * FROM BatchSuppliers WHERE BatchID = @BatchID ORDER BY AllocatedQuantity DESC');
        
        // Render this data in a simple HTML page
        res.send(`
            <html>
            <head><title>Batch ${batchId} Info</title></head>
            <body>
                <h1>Batch ${batchId}</h1>
                <p>Product: ${batchResult.recordset[0].ProductType}</p>
                <p>Total Quantity: ${batchResult.recordset[0].TotalQuantity}</p>
                
                <h2>Suppliers</h2>
                <table border="1">
                   <tr>
					<th>Supplier</th>
					<th>RBU</th>
					<th>Quantity</th>
				</tr>
				${suppliersResult.recordset.map(s => `
					<tr>
						<td>${s.SupplierName}</td>
						<td>${s.RBU}</td>
						<td>${s.AllocatedQuantity}</td>
					</tr>
				`).join('')}

                </table>
            </body>
            </html>
        `);
        
    } catch (error) {
        res.status(500).send('Error loading batch information');
    }
});


// TotalQuantityReceived RBU wise Code

app.get("/getTotalQuantityReceivedSupplier", async (req, res) => {
    const { startDate, endDate } = req.query;

    // Log the received dates for debugging
    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    // Check if startDate or endDate is missing
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        // SQL query to fetch the total quantity received for each RBU
        const result = await sql.query(`
            SELECT 
                rq.RBU, 
                s.Name AS SupplierName, 
                SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) AS total_qty
            FROM 
                ReceiveQuantity rq
            INNER JOIN 
                suppliers s ON rq.SupplierId = s.SupplierId
            WHERE 
                CONVERT(DATE, rq.Date, 105) BETWEEN '${startDate}' AND '${endDate}'
            GROUP BY 
                rq.RBU, s.Name
        `);

        // Check if there are results
        if (result.recordset.length > 0) {
            // Return the result as an array of objects
            res.json({ data: result.recordset });
        } else {
            // If no results, send a message
            res.json({ data: [] });
        }
    } catch (err) {
        console.error("Error fetching total quantity received:", err);
        res.status(500).json({ error: "Database query error" });
    }
});


// API endpoint
app.get('/getMonthlyReport', async (req, res) => {
    const { startDate, endDate } = req.query;

    // Log the received dates for debugging
    console.log(`Received startDate: ${startDate}, endDate: ${endDate}`);

    // Check if startDate or endDate is missing
    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
       

        // Create a new SQL request
        const request = new sql.Request();

        // Add parameters to the request
        request.input('startDate', sql.Date, startDate);
        request.input('endDate', sql.Date, endDate);

        // SQL query to fetch monthly report data
        const query = `
           WITH ReceivingData AS (
				-- Calculate receiving data
				SELECT 
					FORMAT(Date, 'MMM-yyyy') AS Month, -- Use FORMAT to get 'Jan-2025' format
					MONTH(Date) AS MonthNumber,         -- Get month number for sorting
					YEAR(Date) AS YearNumber,           -- Get year for sorting
					SUM(MixedPetQty + NonPetQty + AmberQty) AS TotalReceived,
					COUNT(DISTINCT SupplierID) AS TotalSuppliers,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 0.5 AS CO2Emissions,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 0.01 AS LandfillVolume,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 5.56 AS EnergyUsage,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 0.0055 AS FossilFuelUsage,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 1000 AS WaterUsage,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 0.04 AS MarineUsage,
					SUM(MixedPetQty + NonPetQty + AmberQty) * 40 AS TotalBottlesCollected
				FROM ReceiveQuantity
				WHERE Date BETWEEN @startDate AND @endDate
				GROUP BY FORMAT(Date, 'MMM-yyyy'), MONTH(Date), YEAR(Date)
			),
			DeliveryData AS (
				-- Calculate delivery data
				SELECT 
					FORMAT(date, 'MMM-yyyy') AS Month, 
					MONTH(date) AS MonthNumber, 
					YEAR(date) AS YearNumber, 
					SUM(quantity) AS TotalDelivered
				FROM Delivery
				WHERE date BETWEEN @startDate AND @endDate
				GROUP BY FORMAT(date, 'MMM-yyyy'), MONTH(date), YEAR(date)
			)
			-- Combine receiving and delivery data
			SELECT 
				ISNULL(R.Month, D.Month) AS Month,
				ISNULL(R.TotalReceived, 0) AS TotalReceived,
				ISNULL(R.TotalSuppliers, 0) AS TotalSuppliers,
				ISNULL(R.CO2Emissions, 0) AS CO2Emissions,
				ISNULL(R.LandfillVolume, 0) AS LandfillVolume,
				ISNULL(R.EnergyUsage, 0) AS EnergyUsage,
				ISNULL(R.FossilFuelUsage, 0) AS FossilFuelUsage,
				ISNULL(R.WaterUsage, 0) AS WaterUsage,
				ISNULL(R.MarineUsage, 0) AS MarineUsage,
				ISNULL(R.TotalBottlesCollected, 0) AS TotalBottlesCollected,
				ISNULL(D.TotalDelivered, 0) AS TotalDelivered
			FROM ReceivingData R
			FULL JOIN DeliveryData D 
				ON R.Month = D.Month
			ORDER BY 
				ISNULL(R.YearNumber, D.YearNumber), 
				ISNULL(R.MonthNumber, D.MonthNumber);

        `;

        console.log("Executing query:", query); // Debugging line

        // Execute the query
        const result = await request.query(query);

        console.log("Query result:", result.recordset); // Debugging line

      // Format numbers to two decimal places
			const formattedData = result.recordset.map(row => ({
				...row,
				TotalReceived: parseFloat(row.TotalReceived).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				TotalDelivered: parseFloat(row.TotalDelivered).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				CO2Emissions: parseFloat(row.CO2Emissions).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				LandfillVolume: parseFloat(row.LandfillVolume).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				EnergyUsage: parseFloat(row.EnergyUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				FossilFuelUsage: parseFloat(row.FossilFuelUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				WaterUsage: parseFloat(row.WaterUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				MarineUsage: parseFloat(row.MarineUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
				TotalBottlesCollected: parseFloat(row.TotalBottlesCollected).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
			}));


        res.json({ data: formattedData });
    } catch (err) {
        console.error("Error fetching monthly report:", err);
        res.status(500).json({ error: "Database query error: " + err.message });
    } 
});

// API endpoint for RBU-wise monthly report
app.get('/getRBUMonthlyReport', async (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
        return res.status(400).json({ error: "Missing startDate or endDate" });
    }

    try {
        const request = new sql.Request();
        request.input('startDate', sql.Date, startDate);
        request.input('endDate', sql.Date, endDate);

        const query = `
            WITH ReceivingData AS (
                SELECT 
                    r.RBU,
                    FORMAT(rq.Date, 'MMM-yyyy') AS Month,
                    MONTH(rq.Date) AS MonthNumber,
                    YEAR(rq.Date) AS YearNumber,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) AS TotalReceived,
                    COUNT(DISTINCT rq.SupplierID) AS TotalSuppliers,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 0.5 AS CO2Emissions,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 0.01 AS LandfillVolume,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 5.56 AS EnergyUsage,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 0.0055 AS FossilFuelUsage,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 1000 AS WaterUsage,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 0.04 AS MarineUsage,
                    SUM(rq.MixedPetQty + rq.NonPetQty + rq.AmberQty) * 40 AS TotalBottlesCollected
                FROM ReceiveQuantity rq
                JOIN Supplier s ON rq.SupplierID = s.SupplierID
                JOIN Region r ON s.RegionID = r.RegionID
                WHERE rq.Date BETWEEN @startDate AND @endDate
                GROUP BY r.RBU, FORMAT(rq.Date, 'MMM-yyyy'), MONTH(rq.Date), YEAR(rq.Date)
            ),
            DeliveryData AS (
                SELECT 
                    r.RBU,
                    FORMAT(d.date, 'MMM-yyyy') AS Month,
                    MONTH(d.date) AS MonthNumber,
                    YEAR(d.date) AS YearNumber,
                    SUM(d.quantity) AS TotalDelivered
                FROM Delivery d
                JOIN Customer c ON d.CustomerID = c.CustomerID
                JOIN Region r ON c.RegionID = r.RegionID
                WHERE d.date BETWEEN @startDate AND @endDate
                GROUP BY r.RBU, FORMAT(d.date, 'MMM-yyyy'), MONTH(d.date), YEAR(d.date)
            )
            SELECT 
                ISNULL(R.RBU, D.RBU) AS RBU,
                ISNULL(R.Month, D.Month) AS Month,
                ISNULL(R.TotalReceived, 0) AS TotalReceived,
                ISNULL(R.TotalSuppliers, 0) AS TotalSuppliers,
                ISNULL(R.CO2Emissions, 0) AS CO2Emissions,
                ISNULL(R.LandfillVolume, 0) AS LandfillVolume,
                ISNULL(R.EnergyUsage, 0) AS EnergyUsage,
                ISNULL(R.FossilFuelUsage, 0) AS FossilFuelUsage,
                ISNULL(R.WaterUsage, 0) AS WaterUsage,
                ISNULL(R.MarineUsage, 0) AS MarineUsage,
                ISNULL(R.TotalBottlesCollected, 0) AS TotalBottlesCollected,
                ISNULL(D.TotalDelivered, 0) AS TotalDelivered
            FROM ReceivingData R
            FULL JOIN DeliveryData D 
                ON R.RBU = D.RBU AND R.Month = D.Month
            ORDER BY 
                ISNULL(R.RBU, D.RBU),
                ISNULL(R.YearNumber, D.YearNumber), 
                ISNULL(R.MonthNumber, D.MonthNumber)
        `;

        const result = await request.query(query);

        // Format numbers to two decimal places
        const formattedData = result.recordset.map(row => ({
            ...row,
            TotalReceived: parseFloat(row.TotalReceived).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            TotalDelivered: parseFloat(row.TotalDelivered).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            CO2Emissions: parseFloat(row.CO2Emissions).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            LandfillVolume: parseFloat(row.LandfillVolume).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            EnergyUsage: parseFloat(row.EnergyUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            FossilFuelUsage: parseFloat(row.FossilFuelUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            WaterUsage: parseFloat(row.WaterUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            MarineUsage: parseFloat(row.MarineUsage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            TotalBottlesCollected: parseFloat(row.TotalBottlesCollected).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        }));

        res.json({ data: formattedData });
    } catch (err) {
        console.error("Error fetching RBU monthly report:", err);
        res.status(500).json({ error: "Database query error: " + err.message });
    }
});






// Start server only after DB connection is established
const startServer = async () => {
    await initDbConnection();
    app.listen(port, '0.0.0.0', () => {
        console.log(`Server running on port ${port}`);
    });
};


startServer();

