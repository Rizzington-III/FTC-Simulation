package org.firstinspires.ftc.teamcode;

import android.util.Size;
import com.qualcomm.hardware.dfrobot.HuskyLens;
import com.qualcomm.robotcore.eventloop.opmode.LinearOpMode;
import com.qualcomm.robotcore.eventloop.opmode.TeleOp;
import com.qualcomm.robotcore.hardware.DcMotor;
import com.qualcomm.robotcore.hardware.DcMotorSimple;
import com.qualcomm.robotcore.util.ElapsedTime;
import com.qualcomm.robotcore.util.Range;

@TeleOp(name = "---!Main Code!---", group = "TeleOp")
public class Tournament_Code extends LinearOpMode {

    // Drivetrain Motors
    private DcMotor frontLeft;
    private DcMotor frontRight;
    private DcMotor backLeft;
    private DcMotor backRight;

    // Intake Motor (Expansion Hub Port 0)
    private DcMotor intakeMotor;

    // Shooter Motor / Pollen Shooter (Expansion Hub Port 2)
    private DcMotor shooter;

    // Nectar Shooter Motor (Expansion Hub Port 0)
    private DcMotor nectarShooter;

    // Turret Pivot Motor (Moves the camera to track the AprilTag)
    private DcMotor pivotMotor;

    // Vision (HuskyLens)
    private HuskyLens huskyLens;

    // Turret PID tracking constants
    private final double PIVOT_KP = 0.008;          // Proportional: higher = faster initial snap toward tag
    private final double PIVOT_KI = 0.0005;         // Integral: eliminates steady-state offset so it stays locked
    private final double PIVOT_KD = 0.0006;         // Derivative: dampens momentum/decelerates smoothly to prevent overshoot
    private final double MAX_PIVOT_POWER = 0.85;    // Increased max speed for fast acceleration
    private final double PIXEL_DEADBAND = 5.0;      // Tighter 5px deadband for sharper lock
    private final double PIXEL_OFFSET_BIAS = 5.0;   // Tunable pixel offset/bias (+ or - pixels to shift aim point)

    // PID state tracking variables
    private double integralSum = 0.0;
    private double lastPivotError = 0.0;
    private ElapsedTime pidTimer = new ElapsedTime();
    
    // Distance-based shooter power constants (shared distance bounds, separate power limits)
    private final int MIN_TARGET_WIDTH = 30;   // Target far away (small width) -> max power
    private final int MAX_TARGET_WIDTH = 200;  // Target close (large width) -> min power

    // Main / Pollen Shooter power limits (lowered slightly since it was overshooting)
    private final double MIN_SHOOTER_POWER = 0.2;
    private final double MAX_SHOOTER_POWER = 0.8;
    // Nectar Shooter power limits (raised slightly since it was undershooting)
    private final double MIN_NECTAR_SHOOTER_POWER = 0.4;
    private final double MAX_NECTAR_SHOOTER_POWER = 1.0;

    // Intake toggle tracking state
    private boolean intakeOn = false;
    private boolean wasSquarePressed = false;

    @Override
    public void runOpMode() {
        // Initialize Drivetrain Motors from Hardware Map
        frontLeft = hardwareMap.get(DcMotor.class, "frontLeft");
        frontRight = hardwareMap.get(DcMotor.class, "frontRight");
        backLeft = hardwareMap.get(DcMotor.class, "backLeft");
        backRight = hardwareMap.get(DcMotor.class, "backRight");

        // Initialize Intake Motor (Configured name in Robot Config for Expansion Hub Port 0)
        intakeMotor = hardwareMap.get(DcMotor.class, "intakeMotor");

        // Initialize Shooter Motor (Expansion Hub Port 2)
        shooter = hardwareMap.get(DcMotor.class, "Shooter");

        // Initialize Nectar Shooter Motor (Expansion Hub Port 0)
        nectarShooter = hardwareMap.get(DcMotor.class, "nectarShooter");

        // Initialize Turret Pivot Motor
        pivotMotor = hardwareMap.get(DcMotor.class, "pivotMotor");
        pivotMotor.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.BRAKE);

        // Reverse left side motors so positive power moves the robot forward
        frontLeft.setDirection(DcMotorSimple.Direction.REVERSE);
        backLeft.setDirection(DcMotorSimple.Direction.REVERSE);

        // Optional: Enable brake behavior for sharper stopping
        frontLeft.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.BRAKE);
        frontRight.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.BRAKE);
        backLeft.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.BRAKE);
        backRight.setZeroPowerBehavior(DcMotor.ZeroPowerBehavior.BRAKE);

        // Initialize HuskyLens on I2C
        huskyLens = hardwareMap.get(HuskyLens.class, "Camera");
        if (!huskyLens.knock()) {
            telemetry.addData("HuskyLens", "Communication failed! Check connection/I2C port.");
        } else {
            telemetry.addData("HuskyLens", "Communicating properly");
        }
        huskyLens.selectAlgorithm(HuskyLens.Algorithm.TAG_RECOGNITION);

        telemetry.addData("Status", "Initialized & Ready!");
        telemetry.update();

        waitForStart();
        pidTimer.reset();

        while (opModeIsActive()) {
            // ==================== 1. DRIVETRAIN CONTROLS ====================
            // Standard Gamepad 1 drive controls with basic cubic scaling for fine control
            double forward = Math.pow(-gamepad1.left_stick_y, 3); // Reversed stick to match standard field directions
            double strafe = Math.pow(gamepad1.left_stick_x * 1.1, 3); // Counteract side-slip
            double rotate = Math.pow(gamepad1.right_stick_x, 3);

            // Calculate Mecanum power distribution
            double denominator = Math.max(Math.abs(forward) + Math.abs(strafe) + Math.abs(rotate), 1.0);
            double frontLeftPower = (forward + strafe + rotate) / denominator;
            double backLeftPower = (forward - strafe + rotate) / denominator;
            double frontRightPower = (forward - strafe - rotate) / denominator;
            double backRightPower = (forward + strafe - rotate) / denominator;

            frontLeft.setPower(frontLeftPower);
            backLeft.setPower(backLeftPower);
            frontRight.setPower(frontRightPower);
            backRight.setPower(backRightPower);

            // ==================== 2. INTAKE CONTROL (SQUARE / X BUTTON) ====================
            // Pressing Square (gamepad1.x) toggles intake state ON or OFF
            if (gamepad1.x && !wasSquarePressed) {
                intakeOn = !intakeOn;
            }
            wasSquarePressed = gamepad1.x; // Save current frame state for debouncing

            // Send power to intake motor based on state
            intakeMotor.setPower(intakeOn ? 1.0 : 0.0);

            // ==================== 3. HUSKYLENS APRILTAG DISTANCE & POSE SHOOTER CONTROL ====================
            HuskyLens.Block targetBlock = null;
            HuskyLens.Block[] blocks = huskyLens.blocks();

            // Detect ANY visible AprilTag block
            if (blocks != null && blocks.length > 0) {
                targetBlock = blocks[0]; // Lock onto the first detected AprilTag
            }

            double shooterPower = 0.0;
            double nectarShooterPower = 0.0;
            double pivotPower = 0.0;
            double targetXOffset = 0.0;
            double targetYOffset = 0.0;

            if (targetBlock != null) {
                // Calculate estimated pose offsets (HuskyLens frame center is ~160px X, 120px Y)
                // Adds PIXEL_OFFSET_BIAS so the turret locks slightly further over by that set pixel amount
                targetXOffset = (targetBlock.x - 160) + PIXEL_OFFSET_BIAS;
                targetYOffset = targetBlock.y - 120; // Vertical pixel offset from center

                // Calculate delta time for PID
                double dt = pidTimer.seconds();
                pidTimer.reset();

                // Calculate turret PID tracking power to accelerate quickly and decelerate smoothly
                if (Math.abs(targetXOffset) > PIXEL_DEADBAND) {
                    // Proportional term (fast response to distance from center)
                    double pTerm = targetXOffset * PIVOT_KP;

                    // Integral term (accumulates small errors to stay locked on; capped to prevent windup)
                    integralSum = Range.clip(integralSum + (targetXOffset * dt), -100.0, 100.0);
                    double iTerm = integralSum * PIVOT_KI;

                    // Derivative term (brakes/decelerates as the turret approaches the center)
                    double derivative = (dt > 0) ? (targetXOffset - lastPivotError) / dt : 0.0;
                    double dTerm = derivative * PIVOT_KD;

                    pivotPower = Range.clip(pTerm + iTerm + dTerm, -MAX_PIVOT_POWER, MAX_PIVOT_POWER);
                } else {
                    // Reset integral when locked inside the deadband so it holds steady
                    integralSum = 0.0;
                    pivotPower = 0.0;
                }
                lastPivotError = targetXOffset;

                // Shared distance ratio (0.0 when far away, 1.0 when close)
                double targetWidth = targetBlock.width;
                double powerRatio = Range.clip(
                        (targetWidth - MIN_TARGET_WIDTH) / (double)(MAX_TARGET_WIDTH - MIN_TARGET_WIDTH),
                        0.0, 1.0
                );

                // Calculate separate powers using the exact same distance ratio
                shooterPower = Range.clip(
                        MAX_SHOOTER_POWER - powerRatio * (MAX_SHOOTER_POWER - MIN_SHOOTER_POWER),
                        MIN_SHOOTER_POWER, MAX_SHOOTER_POWER
                );
                nectarShooterPower = Range.clip(
                        MAX_NECTAR_SHOOTER_POWER - powerRatio * (MAX_NECTAR_SHOOTER_POWER - MIN_NECTAR_SHOOTER_POWER),
                        MIN_NECTAR_SHOOTER_POWER, MAX_NECTAR_SHOOTER_POWER
                );
            } else {
                // Shut down shooters, stop turret, and reset PID memory when no target block is detected
                shooterPower = 0.0;
                nectarShooterPower = 0.0;
                pivotPower = 0.0;
                integralSum = 0.0;
                lastPivotError = 0.0;
                pidTimer.reset();
            }
            shooter.setPower(shooterPower);
            nectarShooter.setPower(nectarShooterPower);
            pivotMotor.setPower(pivotPower);

            // Driver Telemetry Output
            telemetry.addData("Intake Status", intakeOn ? "RUNNING (100%)" : "STOPPED");
            telemetry.addData("Shooters", targetBlock != null
                    ? String.format("Pollen: %.2f | Nectar: %.2f", shooterPower, nectarShooterPower)
                    : "OFF (No AprilTag)");
            telemetry.addData("Turret Pivot Power", "%.2f", pivotPower);
            if (targetBlock != null) {
                telemetry.addData("AprilTag ID", targetBlock.id);
                telemetry.addData("Pose X Offset (w/ Bias)", "%.1f px", targetXOffset);
                telemetry.addData("Pose Y Offset", "%.1f px", targetYOffset);
                telemetry.addData("Target Block Width", "%d px", targetBlock.width);
            }
            telemetry.addData("Drive Powers", "FL: %.2f | FR: %.2f | BL: %.2f | BR: %.2f",
                    frontLeftPower, frontRightPower, backLeftPower, backRightPower);
            telemetry.update();
        }
    }
}