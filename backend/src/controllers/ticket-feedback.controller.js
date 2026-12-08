import {
    submitTicketFeedback,
    getTicketFeedback
} from '../services/ticket-feedback.service.js';


export const createTicketFeedbackController = ({

    submitFeedbackFn = submitTicketFeedback,

    getFeedbackFn = getTicketFeedback

} = {}) => {

    const context = (req) => ({

        organizationId: req.organization.id,

        memberId: req.organization.memberId,

        role: req.organization.role

    });


    // ========================================================
    // SUBMIT FEEDBACK
    // ========================================================

    const submit = async (req, res, next) => {

        try {

            const result = await submitFeedbackFn({

                ...context(req),

                ticketId: req.params.ticketId,

                feedbackType: req.body?.feedbackType,

                rating: req.body?.rating,

                suggestionAccepted:
                    req.body?.suggestionAccepted,

                resolutionSuccessful:
                    req.body?.resolutionSuccessful,

                comments: req.body?.comments,

                metadata: req.body?.metadata

            });

            return res.status(201).json({

                success: true,

                message: 'Ticket feedback submitted successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // GET FEEDBACK
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const result = await getFeedbackFn({

                ...context(req),

                ticketId: req.params.ticketId,

                page: req.query.page,

                limit: req.query.limit

            });

            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {
        submit,
        list
    };

};


export const ticketFeedbackController =
    createTicketFeedbackController();